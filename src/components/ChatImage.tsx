import { useEffect, useState } from 'react';
import { messageService } from '../services/messageService';
import { MESSAGES } from '../lib/constants';
import type { MessageContent } from '../types';

interface ChatImageProps {
  photo: MessageContent['photo'];
  style?: React.CSSProperties;
  className?: string;
  alt?: string;
}

export default function ChatImage({ photo, style, className, alt = '' }: ChatImageProps) {
  const [imageUrl, setImageUrl] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!photo) {
      setLoading(false);
      setImageUrl('');
      return;
    }

    let isMounted = true;

    const loadImage = async () => {
      try { 
        setLoading(true);
        setError(false);
        
        if (photo.publicUrl && photo.publicUrl.startsWith('blob:')) {
          if (isMounted) {
            setImageUrl(photo.publicUrl);
            setLoading(false);
          }
          return;
        }
        
        // Otherwise, get signed URL from path
        const url = await messageService.getPhotoUrl(photo);
        
        if (isMounted) {
          setImageUrl(url);
        }
      } catch (err) {
        if (import.meta.env.DEV) {
          console.error('Error loading image:', err);
        }
        if (isMounted) {
          setError(true);
        }
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    };

    loadImage();

    return () => {
      isMounted = false;
      setImageUrl((prevUrl) => {
        if (prevUrl && typeof prevUrl === 'string' && prevUrl.startsWith('blob:')) {
          URL.revokeObjectURL(prevUrl);
        }
        return '';
      });
    };
  }, [photo]);

  if (!photo) return null;

  // Fixed dimensions to prevent layout shift
  const fixedStyle: React.CSSProperties = {
    width: `${MESSAGES.IMAGE_SIZE.WIDTH}px`,
    height: `${MESSAGES.IMAGE_SIZE.HEIGHT}px`,
    objectFit: 'cover',
    borderRadius: '8px',
    ...style,
  };

  if (loading) {
    return (
      <div 
        className={`flex items-center justify-center bg-gray-100 ${className || ''}`} 
        style={fixedStyle}
      >
        <span className="text-xs text-gray-500">Loading...</span>
      </div>
    );
  }

  if (error || !imageUrl) {
    return (
      <div 
        className={`flex items-center justify-center bg-gray-100 text-gray-600 ${className || ''}`} 
        style={fixedStyle}
      >
        <span className="text-xs">Failed to load</span>
      </div>
    );
  }

  return (
    <img
      src={imageUrl}
      alt={alt}
      className={className}
      style={fixedStyle}
      loading="lazy"
      onError={() => setError(true)}
    />
  );
}

