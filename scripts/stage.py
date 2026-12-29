"""Windows only. Local, synthetic staging. No inputs for database URLs or production credentials."""
import argparse, getpass, json, os, re, secrets, shutil, socket, subprocess, sys, tempfile
from pathlib import Path

root = Path(__file__).resolve().parents[1]
state = Path(os.environ['TEMP']).resolve() / 'nexra-advance-staging-2addced'
db = 'nx_synthetic_stage'
owner = 'nx_stage_owner'
role = 'nx_stage_app'
node = shutil.which('node')
parser = argparse.ArgumentParser()
parser.add_argument('command', choices=['prepare', 'verify', 'start', 'sandbox', 'build'])
parser.add_argument('--origin', help='Approved public HTTPS staging origin, no path')
args = parser.parse_args()

def require(ok, reason):
    if not ok:
        raise SystemExit(reason)

require(os.name == 'nt' and node, 'Use Windows with Node.js and PostgreSQL 19.')
require(not Path('/app/.dev.env.json').exists(), 'Unexpected global dotenv input.')
require(not any(f for f in root.glob('.env*') if f.name != '.env.example'), 'Remove local dotenv inputs from the staging workspace first.')
require(subprocess.check_output(['git','-C',root,'branch','--show-current'], text=True).strip() ==
        'feature/custom-order-advance-payments', 'Wrong branch.')
require(not state.is_symlink() and state.resolve() == state, 'Unexpected staging path.')
if args.command == 'prepare':
    require(not state.exists(), 'Staging already exists. Use verify or start. No state overwritten.')
    state.mkdir()
    who = subprocess.check_output(['whoami'], text=True).strip()
    subprocess.run(['icacls',state,'/inheritance:r','/grant:r',who+':(OI)(CI)F'],check=True,stdout=subprocess.DEVNULL)
else:
    require((state/'identity.json').is_file(), 'Run prepare first.')
require(not (state/'.env').exists() and not (state/'data/postmaster.pid').exists(),
        'Unexpected dotenv file or cluster already running. Do not start another instance.')

clean = {k:v for k,v in os.environ.items() if k.upper() in
         {'PATH','SYSTEMROOT','WINDIR','TEMP','TMP','PATHEXT','COMSPEC','SYSTEMDRIVE'}}
clean.update(HOME=str(state),USERPROFILE=str(state),PGCONNECT_TIMEOUT='4',PGPASSFILE=str(state/'none'),
             PRISMA_HIDE_UPDATE_MESSAGE='true',CHECKPOINT_DISABLE='1')
def run(*cmd, extra=None, text=None, timeout=120, capture=True):
    result = subprocess.run(cmd,cwd=state,env={**clean, **(extra or {})},input=text,
        text=True,encoding='utf8',stdout=subprocess.PIPE if capture else None,
        check=True,timeout=timeout)
    return result.stdout

if args.command == 'prepare':
    with socket.socket() as sock:
        sock.bind(('127.0.0.1',0))
        port = str(sock.getsockname()[1])
    cfg = dict(port=port, owner=secrets.token_hex(32), app=secrets.token_hex(32), jwt=secrets.token_hex(48))
    (state/'init.pass').write_text(cfg['owner']+'\n',encoding='ascii')
    run('initdb','-D','data','-U',owner,'--pwfile=init.pass','--auth=scram-sha-256','--locale=C','-E','UTF8')
    (state/'init.pass').unlink()
    require((state/'data/PG_VERSION').read_text().strip()=='19','Expected PostgreSQL 19.')
    cfg['system'] = re.search(r'Database system identifier:\s*(\d+)',run('pg_controldata','data',extra={'LC_ALL':'C'}))[1]
    baseline = run('git','-c','safe.directory='+root.as_posix(),'-C',root,'show','2addced:prisma/schema.prisma')
    (state/'baseline.prisma').write_text(baseline,encoding='utf8')
    schema = run(node,root/'node_modules/prisma/build/index.js','migrate','diff','--from-empty',
                 '--to-schema-datamodel','baseline.prisma','--script')
else:
    cfg = json.loads((state/'identity.json').read_text())
    port = cfg['port']
require(port.isdigit() and 1024 < int(port) <= 65535, 'Invalid local port.')
require(all(re.fullmatch('[0-9a-f]+',cfg[k]) for k in ('app','owner','jwt')),'Invalid staging state.')

def sql(statement, name=db):
    return run('psql','-X','-qAt','-w','-v','ON_ERROR_STOP=1','-h','127.0.0.1','-p',port,
               '-U',owner,'-d',name,text=statement,extra={'PGPASSWORD':cfg['owner']}).strip()

def identify(name):
    result = sql("""SELECT current_database(),current_user,inet_server_addr(),inet_server_port(),
        system_identifier,current_setting('data_directory') FROM pg_control_system();""",name).split('|')
    require(result[:5]==[name,owner,'127.0.0.1',port,cfg['system']] and
            Path(result[5]).resolve()==state/'data','Wrong PostgreSQL identity. Refusing all writes.')
    print('Verified isolated PostgreSQL 19',name,'127.0.0.1',port,flush=True)

def password(label):
    require(sys.stdin.isatty(), 'Use an interactive console for masked input.')
    value = getpass.getpass(label+': ')
    require(14 <= len(value.encode()) <= 64,'Use 14 to 64 bytes and synthetic passwords only.')
    return value

origin = 'https://127.0.0.1:9443'
provider = {}
if args.command == 'sandbox':
    require(re.fullmatch(r'https://[a-z0-9-]+(?:\.[a-z0-9-]+)+',args.origin or '') and
        not args.origin.endswith(('.nexra3d.in','//nexra3d.in','.cashfree.com','.supabase.co')),
        'Supply a dedicated, non-production HTTPS hostname with --origin.')
    origin = args.origin
    require(sys.stdin.isatty(),'Sandbox startup requires a terminal.')
    app_id = getpass.getpass('Cashfree TEST App ID (hidden): ').strip()
    require(re.fullmatch(r'TEST[A-Za-z0-9_-]+',app_id),'Refusing unmarked or production app ID.')
    key = getpass.getpass('Cashfree TEST PG secret (hidden): ').strip()
    require(re.fullmatch(r'(?:cfsk_ma_test_|TEST)[A-Za-z0-9_-]+',key),'Refusing unmarked or production secret.')
    provider = dict(CASHFREE_APP_ID=app_id,CASHFREE_SECRET_KEY=key,CASHFREE_WEBHOOK_SECRET=key)
else:
    require(not args.origin,'Public ingress only available in sandbox mode.')

settings = dict(NODE_ENV='production',NEXRA_LOCAL_STAGE='1',ALLOW_RUNTIME_DDL='false',
    CUSTOM_ORDER_ADVANCE_PAYMENTS_ENABLED='true',CASHFREE_ENV='SANDBOX',VITE_CASHFREE_ENV='sandbox',
    APP_URL=origin,ALLOWED_ORIGINS='https://127.0.0.1:9443',JWT_SECRET=cfg['jwt'],
    INVOICE_STORAGE_DIR=str(state/'invoices'),NX_STAGE_ID=cfg['system'],
    DATABASE_URL=f"postgresql://{role}:{cfg['app']}@127.0.0.1:{port}/{db}",**provider)
if args.command in ('start','sandbox'):
    settings.update(NX_ADMIN_PASSWORD=password('Choose a local staging admin password'),
                    NX_CUSTOMER_PASSWORD=password('Choose a separate synthetic customer password'))
    require(settings['NX_ADMIN_PASSWORD']!=settings['NX_CUSTOMER_PASSWORD'],'Choose distinct credentials.')

if args.command=='prepare':
    run('openssl','req','-x509','-newkey','rsa:2048','-nodes','-days','30','-keyout','stage.key',
        '-out','stage.crt','-subj','/CN=127.0.0.1','-addext','subjectAltName=IP:127.0.0.1,DNS:localhost',
        '-addext','basicConstraints=critical,CA:FALSE')
if args.command in ('prepare','build'):
    # Build with a clean environment before passing any private settings to Node.
    run(node,root/'node_modules/vite/bin/vite.js','build',root,'--outDir',state/'web',
        '--mode','staging',extra={'VITE_CASHFREE_ENV':'sandbox'},capture=False)
if args.command == 'build': sys.exit(0)
print(run('openssl','x509','-in','stage.crt','-noout','-fingerprint','-sha256').strip())
run('pg_ctl','-D','data','-l','stage-pg.log','-o','-h 127.0.0.1 -p '+port,'-w','start',capture=False)
try:
    if args.command=='prepare':
        identify('postgres')
        sql('CREATE DATABASE nx_synthetic_stage;', 'postgres')
        identify(db)
        # Start with an empty reconstruction of the original 11-migration schema.
        # This dedicated cluster has no other clients. Abort on any mismatch.
        require(sql("SELECT count(*) FROM pg_tables WHERE schemaname='public'")=='0','Staging DB not empty.')
        sql('BEGIN;\n'+schema+'\nCOMMIT;')
        identify(db)
        migration = (root/'prisma/migrations/20261229000000_custom_payment_ledger/migration.sql').read_text()
        sql('BEGIN;\n'+migration+'\nCOMMIT;')
        identify(db)
        sql(f"""BEGIN;
        CREATE ROLE nx_stage_app LOGIN PASSWORD '{cfg['app']}';
        GRANT CONNECT ON DATABASE nx_synthetic_stage TO nx_stage_app;
        GRANT USAGE ON SCHEMA public TO nx_stage_app;
        GRANT SELECT,INSERT,UPDATE ON ALL TABLES IN SCHEMA public TO nx_stage_app;
        REVOKE ALL ON collection_attempts,collection_receipts FROM nx_stage_app;
        GRANT SELECT,INSERT,UPDATE(status) ON collection_attempts TO nx_stage_app;
        GRANT SELECT,INSERT ON collection_receipts TO nx_stage_app;
        CREATE POLICY stage_attempts ON collection_attempts TO nx_stage_app USING(true) WITH CHECK(true);
        CREATE POLICY stage_receipts ON collection_receipts TO nx_stage_app USING(true) WITH CHECK(true);
        CREATE TABLE nx_stage_identity (system_id text primary key);
        INSERT INTO nx_stage_identity VALUES ('{cfg['system']}');
        GRANT SELECT ON nx_stage_identity TO nx_stage_app;
        COMMIT;""")
        (state/'identity.json').write_text(json.dumps(cfg), encoding='ascii')
    identify(db)
    require(sql('SELECT system_id FROM nx_stage_identity')==cfg['system'],'Missing staging marker.')
    run(node,root/'scripts/stage-server.mjs',args.command,extra=settings,capture=False,timeout=None)
except KeyboardInterrupt:
    print('Stopping local staging.')
finally:
    run('pg_ctl','-D','data','-m','fast','-w','stop',capture=False)
    print('Staging database stopped. Synthetic data retained locally.')
