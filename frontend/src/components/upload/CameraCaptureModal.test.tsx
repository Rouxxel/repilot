import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import CameraCaptureModal from './CameraCaptureModal';

describe('CameraCaptureModal', () => {
  const originalMediaDevices = navigator.mediaDevices;

  afterEach(() => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: originalMediaDevices,
    });
    vi.restoreAllMocks();
  });

  it('starts live camera with rear-camera preference, captures a JPEG file, and stops tracks on close', async () => {
    const stopTrack = vi.fn();
    const fakeStream = {
      getTracks: () => [{ stop: stopTrack }],
    } as unknown as MediaStream;

    const getUserMedia = vi.fn().mockResolvedValue(fakeStream);
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia },
    });

    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    const drawImage = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage,
    } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(
      (callback) => {
        callback(new Blob(['jpeg-bytes'], { type: 'image/jpeg' }));
      },
    );

    const onCapture = vi.fn();
    const onClose = vi.fn();

    render(
      <CameraCaptureModal
        isOpen
        title="Take Site Photo"
        onClose={onClose}
        onCapture={onCapture}
      />,
    );

    await waitFor(() => {
      expect(getUserMedia).toHaveBeenCalledWith(
        expect.objectContaining({
          audio: false,
          video: expect.objectContaining({
            facingMode: { ideal: 'environment' },
          }),
        }),
      );
    });

    const snapBtn = screen.getByTestId('camera-snap-button');
    await waitFor(() => {
      expect(snapBtn).not.toBeDisabled();
    });

    fireEvent.click(snapBtn);

    expect(drawImage).toHaveBeenCalled();
    expect(onCapture).toHaveBeenCalledTimes(1);
    const capturedFile = onCapture.mock.calls[0][0] as File;
    expect(capturedFile).toBeInstanceOf(File);
    expect(capturedFile.type).toBe('image/jpeg');
    expect(capturedFile.name).toMatch(/^camera-photo-.*\.jpg$/);
    expect(stopTrack).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it('shows permission error and triggers fallback file picker when camera access is denied', async () => {
    const deniedError = new DOMException('Permission denied', 'NotAllowedError');
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockRejectedValue(deniedError),
      },
    });

    const onClose = vi.fn();
    const onFallbackFilePicker = vi.fn();

    render(
      <CameraCaptureModal
        isOpen
        onClose={onClose}
        onCapture={vi.fn()}
        onFallbackFilePicker={onFallbackFilePicker}
      />,
    );

    expect(
      await screen.findByText(/Camera permission was denied/i),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: /Choose Photo from Device/i }),
    );
    expect(onClose).toHaveBeenCalled();
    expect(onFallbackFilePicker).toHaveBeenCalled();
  });
});
