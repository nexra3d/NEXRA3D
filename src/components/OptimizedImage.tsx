import React, { useState } from 'react';
import { DEFAULT_IMAGE_SRC, getOptimizedImageSources, ImageOptimizationOptions, normalizeImageSrc } from '../lib/imageOptimization';

export interface OptimizedImageProps extends Omit<React.ImgHTMLAttributes<HTMLImageElement>, 'src'> {
  src?: string | null;
  alt: string;
  priority?: boolean;
  pictureClassName?: string;
  width?: number;
  height?: number;
  quality?: number;
  widths?: number[];
  sizes?: string;
  fallbackSrc?: string | null;
}

export const OptimizedImage: React.FC<OptimizedImageProps> = ({ src, fallbackSrc, ...props }) => {
  const sources = [...new Set([normalizeImageSrc(src), normalizeImageSrc(fallbackSrc), DEFAULT_IMAGE_SRC].filter(Boolean))];
  // Reset the retry sequence when the caller supplies a different image.
  return <ImageWithFallback key={JSON.stringify(sources)} sources={sources} {...props} />;
};

type ImageWithFallbackProps = Omit<OptimizedImageProps, 'src' | 'fallbackSrc'> & { sources: string[] };

const ImageWithFallback: React.FC<ImageWithFallbackProps> = ({
  sources,
  alt,
  priority = false,
  className = '',
  pictureClassName = 'w-full h-full block',
  width,
  height,
  quality,
  widths,
  sizes = '(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw',
  referrerPolicy = 'no-referrer',
  onError,
  ...rest
}) => {
  const [index, setIndex] = useState(0);
  const activeSrc = sources[index];
  const optimizationOptions: ImageOptimizationOptions = {
    width,
    height,
    quality,
    widths
  };

  const { avifSrcSet, webpSrcSet, avifSrc, webpSrc, jpegSrc } = getOptimizedImageSources(
    activeSrc,
    optimizationOptions
  );

  const handleError = (e: React.SyntheticEvent<HTMLImageElement, Event>) => {
    if (index + 1 < sources.length) {
      setIndex(index + 1);
    }
    if (onError) {
      onError(e);
    }
  };

  // If SVGs or data URLs, picture source elements are not needed
  const isSvgOrData = activeSrc.endsWith('.svg') || activeSrc.startsWith('data:');

  if (isSvgOrData) {
    return (
      <img
        src={activeSrc}
        alt={alt}
        loading={priority ? 'eager' : 'lazy'}
        decoding="async"
        referrerPolicy={referrerPolicy}
        className={className}
        width={width}
        height={height}
        onError={handleError}
        {...rest}
      />
    );
  }

  return (
    <picture className={pictureClassName}>
      {/* 1. Next-Gen AVIF: Highest compression & quality efficiency */}
      <source
        type="image/avif"
        srcSet={avifSrcSet || avifSrc}
        sizes={sizes}
      />
      
      {/* 2. Next-Gen WebP: Universal modern browser compatibility */}
      <source
        type="image/webp"
        srcSet={webpSrcSet || webpSrc}
        sizes={sizes}
      />
      
      {/* 3. Progressive JPEG Fallback with Native Lazy-Loading for Below-The-Fold Images */}
      <img
        src={jpegSrc}
        alt={alt}
        loading={priority ? 'eager' : 'lazy'}
        decoding="async"
        referrerPolicy={referrerPolicy}
        className={className}
        width={width}
        height={height}
        onError={handleError}
        {...rest}
      />
    </picture>
  );
};
