import { act, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TurnstileWidget, type TurnstileWidgetHandle } from './TurnstileWidget';

type RenderOptions = {
  sitekey: string;
  callback: (token: string) => void;
  'expired-callback': () => void;
  'error-callback': () => void;
};

describe('TurnstileWidget', () => {
  let renderOptions: RenderOptions | null;
  const renderMock = vi.fn((_el: HTMLElement, options: RenderOptions) => {
    renderOptions = options;
    return 'widget-1';
  });
  const resetMock = vi.fn();
  const removeMock = vi.fn();

  beforeEach(() => {
    renderOptions = null;
    renderMock.mockClear();
    resetMock.mockClear();
    removeMock.mockClear();
    // Skrip Cloudflare dianggap sudah termuat: komponen tidak menambah
    // <script> baru dan langsung me-render widget.
    window.turnstile = { render: renderMock, reset: resetMock, remove: removeMock };
  });

  afterEach(() => {
    delete window.turnstile;
  });

  it('me-render widget dengan site key dan meneruskan token via callback', async () => {
    const onTokenChange = vi.fn();
    render(<TurnstileWidget siteKey="site-key-123" onTokenChange={onTokenChange} />);

    expect(await screen.findByTestId('turnstile-widget')).toBeTruthy();
    expect(renderMock).toHaveBeenCalledTimes(1);
    expect(renderOptions?.sitekey).toBe('site-key-123');

    act(() => renderOptions?.callback('token-abc'));
    expect(onTokenChange).toHaveBeenCalledWith('token-abc');
  });

  it('token kedaluwarsa: token dikosongkan dan widget di-reset', async () => {
    const onTokenChange = vi.fn();
    render(<TurnstileWidget siteKey="site-key-123" onTokenChange={onTokenChange} />);
    await screen.findByTestId('turnstile-widget');

    act(() => renderOptions?.['expired-callback']());
    expect(onTokenChange).toHaveBeenCalledWith(null);
    expect(resetMock).toHaveBeenCalledWith('widget-1');
  });

  it('error widget: token dikosongkan dan onError dipanggil', async () => {
    const onTokenChange = vi.fn();
    const onError = vi.fn();
    render(<TurnstileWidget siteKey="site-key-123" onTokenChange={onTokenChange} onError={onError} />);
    await screen.findByTestId('turnstile-widget');

    act(() => renderOptions?.['error-callback']());
    expect(onTokenChange).toHaveBeenCalledWith(null);
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it('reset() lewat ref me-reset widget, unmount membersihkan widget', async () => {
    const ref = createRef<TurnstileWidgetHandle>();
    const { unmount } = render(
      <TurnstileWidget ref={ref} siteKey="site-key-123" onTokenChange={vi.fn()} />,
    );
    await screen.findByTestId('turnstile-widget');

    act(() => ref.current?.reset());
    expect(resetMock).toHaveBeenCalledWith('widget-1');

    unmount();
    expect(removeMock).toHaveBeenCalledWith('widget-1');
  });
});
