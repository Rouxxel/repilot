import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fireEvent, render, screen, within } from '@testing-library/react';
import App from '../App';

describe('Repilot mobile-first App shell & checklist contract', () => {
  it('renders the Repilot brand header, split-pane container, and mobile field navigation', () => {
    render(<App />);

    expect(
      screen.getByRole('heading', { level: 1, name: /repilot/i }),
    ).toBeInTheDocument();
    expect(screen.getByText(/site visit copilot/i)).toBeInTheDocument();

    const splitPane = screen.getByTestId('visit-split-pane');
    expect(splitPane).toBeInTheDocument();
    expect(
      within(splitPane).getByRole('heading', { name: /reonic checklist canvas/i }),
    ).toBeInTheDocument();
    expect(
      within(splitPane).getByRole('heading', {
        name: /flags & evidence inspector/i,
      }),
    ).toBeInTheDocument();

    const mobileNav = screen.getByRole('navigation', {
      name: /mobile field actions/i,
    });
    expect(
      within(mobileNav).getByRole('button', { name: /add photo/i }),
    ).toBeInTheDocument();
    expect(
      within(mobileNav).getByRole('button', { name: /voice/i }),
    ).toBeInTheDocument();
  });

  it('switches workspace tabs between Visit, Pipeline Trace, and Evals', () => {
    render(<App />);

    const desktopNav = screen.getByRole('navigation', {
      name: /primary workspace views/i,
    });

    fireEvent.click(
      within(desktopNav).getByRole('button', { name: /pipeline trace/i }),
    );
    expect(
      screen.getByRole('heading', {
        name: /multi-stage pipeline trace inspector/i,
      }),
    ).toBeInTheDocument();

    fireEvent.click(
      within(desktopNav).getByRole('button', { name: /evals & telemetry/i }),
    );
    expect(
      screen.getByRole('heading', {
        name: /synthetic benchmarks & clickhouse telemetry/i,
      }),
    ).toBeInTheDocument();
  });

  it('keeps frontend/src/types/checklist.types.ts byte-for-byte identical to the canonical Reonic schema', () => {
    const frontendTypesPath = resolve(
      __dirname,
      '../types/checklist.types.ts',
    );
    const canonicalTypesPath = resolve(
      __dirname,
      '../../../documentation/challenge/images/image_jsons/checklist.types.ts',
    );

    const frontendBytes = readFileSync(frontendTypesPath);
    const canonicalBytes = readFileSync(canonicalTypesPath);

    expect(frontendBytes.length).toBeGreaterThan(0);
    expect(frontendBytes.length).toBe(canonicalBytes.length);
    expect(Buffer.compare(frontendBytes, canonicalBytes)).toBe(0);
  });
});
