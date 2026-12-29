"""Standalone opt-in audit. Never opens an existing cluster or accepts a database URL."""
import os, secrets, shutil, socket, subprocess, tempfile
from pathlib import Path
root = Path(__file__).resolve().parents[1]
assert not (Path('/app') / '.dev.env.json').exists()
node = shutil.which('node')
tools = {name: shutil.which(name) for name in ['initdb','pg_ctl','psql']}
if not all(tools.values()):
    raise SystemExit('Local PostgreSQL tools unavailable')
env = {k:v for k,v in os.environ.items() if k.upper() in
       {'PATH','SYSTEMROOT','WINDIR','TEMP','TMP','PATHEXT','COMSPEC','SYSTEMDRIVE'}}
with tempfile.TemporaryDirectory(prefix='nexra-pg-') as tmp:
    work = Path(tmp)
    env.update(HOME=tmp, USERPROFILE=tmp, PGCONNECT_TIMEOUT='4', PGPASSFILE=str(work/'none'),
               PRISMA_HIDE_UPDATE_MESSAGE='true', CHECKPOINT_DISABLE='1')
    def run(*args, text=None, extra=None, capture=False):
        return subprocess.run(args, cwd=work, input=text, text=True, encoding='utf8',
            stdout=subprocess.PIPE if capture else None, env={**env, **(extra or {})},
            check=True, timeout=90).stdout
    baseline = run('git', '-c', 'safe.directory='+root.as_posix(), '-C', root, 'show', '2addced:prisma/schema.prisma', capture=True)
    (work/'baseline.prisma').write_text(baseline, encoding='utf8')
    schema = run(node, root/'node_modules/prisma/build/index.js', 'migrate','diff','--from-empty',
                 '--to-schema-datamodel','baseline.prisma','--script', capture=True)
    with socket.socket() as sock:
        sock.bind(('127.0.0.1',0))
        port = str(sock.getsockname()[1])
    owner, app = secrets.token_hex(24), secrets.token_hex(24)
    (work/'pw').write_text(owner+'\n', encoding='ascii')
    run(tools['initdb'],'-D','data','-U','nx_owner','--pwfile=pw','--auth=scram-sha-256',
        '--locale=C','-E','UTF8',capture=True)
    def sql(statement, database='nx_audit'):
        return run(tools['psql'],'-X','-qAt','-w','-v','ON_ERROR_STOP=1','-h','127.0.0.1','-p',port,
                   '-U','nx_owner','-d',database,text=statement,extra={'PGPASSWORD':owner},capture=True)
    def start():
        run(tools['pg_ctl'],'-D','data','-l','audit.log','-o','-h 127.0.0.1 -p '+port,'-w','start')
    def stop():
        run(tools['pg_ctl'],'-D','data','-m','fast','-w','stop')
    def worker(mode):
        return [node, str(root/'scripts/collection-pg-worker.mjs'), mode, port]
    start()
    try:
        sql('CREATE DATABASE nx_audit;', 'postgres')
        sql(schema)
        sql(f"""CREATE ROLE nx_app LOGIN PASSWORD '{app}';
          CREATE ROLE anon; CREATE ROLE authenticated;
          ALTER DEFAULT PRIVILEGES GRANT ALL ON TABLES TO anon, authenticated;
          INSERT INTO custom_orders(id,"customerName",phone,amount,"paymentStatus","updatedAt")
          VALUES ('historic','Synthetic','0000000000',100.25,'PAID',now());
          INSERT INTO invoices(id,"invoiceNumber","sequenceNumber","financialYear","sourceType","customOrderId",
            "supplierSnapshot","customerSnapshot","placeOfSupplyState","subtotalAmount","taxableAmount",
            "totalAmount","hsnSummary","updatedAt") VALUES ('old','TEST/001',1,'2026-27','CUSTOM_ORDER','historic',
            '{{}}','{{}}','Synthetic',100.25,100.25,100.25,'[]',now());""")
        snapshot = """SELECT row_to_json(o) FROM custom_orders o WHERE id='historic';
          SELECT row_to_json(i) FROM invoices i WHERE id='old';
          SELECT sum(amount) FROM custom_orders WHERE "paymentStatus"='PAID';"""
        before = sql(snapshot)
        migration = (root/'prisma/migrations/20261229000000_custom_payment_ledger/migration.sql').read_text()
        sql(migration)
        sql(migration)
        assert before == sql(snapshot)
        assert sql('SELECT count(*) FROM collection_attempts UNION ALL SELECT count(*) FROM collection_receipts').split()==['0','0']
        assert sql("""SELECT bool_or(has_table_privilege(r,t,p)) FROM
          unnest(ARRAY['anon','authenticated']) r CROSS JOIN unnest(ARRAY['collection_receipts','collection_attempts']) t
          CROSS JOIN unnest(ARRAY['INSERT','SELECT','DELETE','UPDATE','TRUNCATE']) p""").strip()=='f'
        sql("""GRANT SELECT,INSERT,UPDATE ON custom_orders, invoice_generation_jobs, invoices TO nx_app;
          GRANT SELECT,INSERT,UPDATE(status) ON collection_attempts TO nx_app;
          GRANT SELECT,INSERT ON collection_receipts TO nx_app;
          CREATE POLICY attempt_backend ON collection_attempts TO nx_app USING(true) WITH CHECK(true);
          CREATE POLICY receipt_backend ON collection_receipts TO nx_app USING(true) WITH CHECK(true);""")
        print('PASS historical order, invoice, revenue, empty ledger and browser ACLs',flush=True)
        env.update(NX_AUDIT_PASSWORD=app)
        run(*worker('prepare'))
        sql("""DO $$ BEGIN
          BEGIN DELETE FROM custom_orders WHERE id='local';
            RAISE EXCEPTION 'order deletion was allowed';
          EXCEPTION WHEN foreign_key_violation OR restrict_violation THEN NULL; END;
          BEGIN DELETE FROM collection_attempts WHERE status='VERIFIED';
            RAISE EXCEPTION 'attempt deletion was allowed';
          EXCEPTION WHEN foreign_key_violation OR restrict_violation THEN NULL; END;
        END $$;
        REVOKE INSERT ON invoice_generation_jobs FROM nx_app;""")
        run(*worker('fail'))
        sql('GRANT INSERT ON invoice_generation_jobs TO nx_app;')
        stop()
        start()
        def race(mode):
            children = [subprocess.Popen(worker(mode),cwd=work,env=env) for _ in range(2)]
            assert [c.wait(timeout=60) for c in children]==[0,0]
        race('reserve')
        assert sql("SELECT count(*) FROM collection_attempts WHERE \"customOrderId\"='race'").strip()=='1'
        race('settle')
        run(*worker('verify'))
        race('invoice')
        assert sql("SELECT count(*) FROM invoices WHERE id <> 'old'").strip()=='1'
        assert sql("SET ROLE nx_app; SELECT count(*) FROM collection_receipts").strip()=='2'
        assert sql("GRANT SELECT ON collection_receipts TO anon; SET ROLE anon; SELECT count(*) FROM collection_receipts").strip()=='0'
        print('PASS independent workers, invoice uniqueness, RLS visibility',flush=True)
    finally:
        stop()
