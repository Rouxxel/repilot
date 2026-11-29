import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, Loader2, RefreshCw, Upload, X } from 'lucide-react';
import { isLiveCameraSupported } from '../../utils/camera';

function getErrorName(err: unknown): string {
  if (err && typeof err === 'object' && 'name' in err) {
    return String((err as { name?: unknown }).name ?? '');
  }
  return '';
}

export type CameraCaptureModalProps = {
  isOpen: boolean;
  title?: string;
  onClose: () => void;
  onCapture: (file: File) => void;
  onFallbackFilePicker?: () => void;
};

type FacingMode = 'environment' | 'user';

function stopStream(stream: MediaStream | null): void {
  if (!stream) {
    return;
  }
  for (const track of stream.getTracks()) {
    track.stop();
  }
}

export default function CameraCaptureModal({
  isOpen,
  title = 'Take Site Photo',
  onClose,
  onCapture,
  onFallbackFilePicker,
}: CameraCaptureModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [facingMode, setFacingMode] = useState<FacingMode>('environment');
  const [isStarting, setIsStarting] = useState(false);
  const [isCapturing, setIsCapturing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleClose = useCallback(() => {
    stopStream(streamRef.current);
    streamRef.current = null;
    onClose();
  }, [onClose]);

  useEffect(() => {
    if (!isOpen) {
      stopStream(streamRef.current);
      streamRef.current = null;
      return;
    }

    let cancelled = false;

    const startCamera = async () => {
      setIsStarting(true);
      setErrorMessage(null);
      stopStream(streamRef.current);
      streamRef.current = null;

      if (!isLiveCameraSupported()) {
        if (!cancelled) {
          setErrorMessage(
            'Live camera access is unavailable in this browser. Choose a photo from your device instead.',
          );
          setIsStarting(false);
        }
        return;
      }

      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: facingMode },
              width: { ideal: 1920 },
              height: { ideal: 1080 },
            },
            audio: false,
          });
        } catch (err) {
          const errName = getErrorName(err);
          if (errName === 'OverconstrainedError' || errName === 'NotFoundError') {
            stream = await navigator.mediaDevices.getUserMedia({
              video: true,
              audio: false,
            });
          } else {
            throw err;
          }
        }

        if (cancelled) {
          stopStream(stream);
          return;
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {
            // Autoplay promise may reject in non-interactive environments
          });
        }
      } catch (err) {
        if (cancelled) {
          return;
        }
        const errName = getErrorName(err);
        if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
          setErrorMessage(
            'Camera permission was denied. Allow camera access in your browser or choose a photo from your device.',
          );
        } else if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
          setErrorMessage(
            'No camera was detected on this device. Choose a photo from your device instead.',
          );
        } else {
          setErrorMessage(
            'Could not open the camera. Make sure no other app is using it, or choose a photo from your device.',
          );
        }
      } finally {
        if (!cancelled) {
          setIsStarting(false);
        }
      }
    };

    void startCamera();

    return () => {
      cancelled = true;
      stopStream(streamRef.current);
      streamRef.current = null;
    };
  }, [isOpen, facingMode]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        handleClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, handleClose]);

  const handleSnapPhoto = useCallback(() => {
    const video = videoRef.current;
    if (!video || isStarting || isCapturing || errorMessage) {
      return;
    }

    const width = video.videoWidth || 1280;
    const height = video.videoHeight || 720;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      setErrorMessage('Could not capture frame from camera.');
      return;
    }

    setIsCapturing(true);
    ctx.drawImage(video, 0, 0, width, height);

    const finalizeFile = (blob: Blob | null) => {
      setIsCapturing(false);
      if (!blob) {
        setErrorMessage('Failed to encode captured photo. Please try again.');
        return;
      }
      const timestamp = new Date()
        .toISOString()
        .replace(/[:.]/g, '-')
        .slice(0, 19);
      const capturedFile = new File([blob], `camera-photo-${timestamp}.jpg`, {
        type: 'image/jpeg',
      });
      stopStream(streamRef.current);
      streamRef.current = null;
      onCapture(capturedFile);
      onClose();
    };

    if (typeof canvas.toBlob === 'function') {
      canvas.toBlob(finalizeFile, 'image/jpeg', 0.92);
    } else {
      try {
        const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
        const binary = atob(dataUrl.split(',')[1] ?? '');
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) {
          bytes[i] = binary.charCodeAt(i);
        }
        finalizeFile(new Blob([bytes], { type: 'image/jpeg' }));
      } catch {
        finalizeFile(null);
      }
    }
  }, [isStarting, isCapturing, errorMessage, onCapture, onClose]);

  const handleFallbackClick = useCallback(() => {
    stopStream(streamRef.current);
    streamRef.current = null;
    onClose();
    onFallbackFilePicker?.();
  }, [onClose, onFallbackFilePicker]);

  if (!isOpen) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-3 sm:p-6 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      data-testid="camera-capture-modal"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          handleClose();
        }
      }}
    >
      <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-700/80 bg-slate-900 text-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
          <div className="flex items-center gap-2 min-w-0">
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0D9488]/20 text-[#5EEAD4]">
              <Camera className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h3 className="truncate text-sm font-semibold text-white">
                {title}
              </h3>
              <p className="text-[11px] text-slate-400">
                {facingMode === 'environment' ? 'Rear / Main Camera' : 'Front Camera'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close camera"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-300 transition hover:bg-slate-800 hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Live Viewfinder */}
        <div className="relative aspect-[4/3] w-full bg-black sm:aspect-video">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            data-testid="camera-capture-video"
            className={`h-full w-full object-cover ${errorMessage ? 'hidden' : 'block'}`}
          />

          {isStarting && !errorMessage && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/75 text-slate-200">
              <Loader2 className="h-6 w-6 animate-spin text-[#5EEAD4]" aria-hidden="true" />
              <span className="text-xs font-medium">Starting camera…</span>
            </div>
          )}

          {errorMessage && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center">
              <Camera className="h-8 w-8 text-slate-500" aria-hidden="true" />
              <p className="max-w-sm text-xs leading-relaxed text-slate-200">
                {errorMessage}
              </p>
              {onFallbackFilePicker && (
                <button
                  type="button"
                  onClick={handleFallbackClick}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-[#0284C7] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-sky-700"
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  Choose Photo from Device
                </button>
              )}
            </div>
          )}
        </div>

        {/* Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 bg-slate-900/95 px-4 py-3">
          <button
            type="button"
            disabled={isStarting || isCapturing || Boolean(errorMessage)}
            onClick={() =>
              setFacingMode((prev) =>
                prev === 'environment' ? 'user' : 'environment',
              )
            }
            aria-label="Switch camera"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 transition hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Flip</span>
          </button>

          <button
            type="button"
            disabled={isStarting || isCapturing || Boolean(errorMessage)}
            onClick={handleSnapPhoto}
            data-testid="camera-snap-button"
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#0D9488] px-5 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-[#0F766E] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isCapturing ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Camera className="h-4 w-4 text-[#CCFBF1]" aria-hidden="true" />
            )}
            <span>{isCapturing ? 'Capturing…' : 'Snap Photo'}</span>
          </button>

          {onFallbackFilePicker ? (
            <button
              type="button"
              onClick={handleFallbackClick}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 transition hover:bg-slate-700"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Files</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleClose}
              className="inline-flex min-h-11 items-center rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 transition hover:bg-slate-700"
            >
              Cancel
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
