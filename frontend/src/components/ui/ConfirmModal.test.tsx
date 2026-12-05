import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ConfirmModal } from './ConfirmModal';

describe('ConfirmModal', () => {
  it('tidak me-render apa pun saat tertutup', () => {
    render(
      <ConfirmModal open={false} title="Hapus?" description="Yakin?" onConfirm={vi.fn()} onClose={vi.fn()} />,
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('memindahkan fokus ke tombol Batal saat dibuka', () => {
    render(
      <ConfirmModal open title="Hapus?" description="Yakin?" onConfirm={vi.fn()} onClose={vi.fn()} />,
    );
    expect(screen.getByRole('button', { name: 'Batal' })).toHaveFocus();
  });

  it('mengembalikan fokus ke elemen pemicu saat ditutup', () => {
    const { rerender } = render(
      <div>
        <button type="button">Pemicu</button>
        <ConfirmModal open={false} title="Hapus?" description="Yakin?" onConfirm={vi.fn()} onClose={vi.fn()} />
      </div>,
    );
    const trigger = screen.getByRole('button', { name: 'Pemicu' });
    trigger.focus();
    rerender(
      <div>
        <button type="button">Pemicu</button>
        <ConfirmModal open title="Hapus?" description="Yakin?" onConfirm={vi.fn()} onClose={vi.fn()} />
      </div>,
    );
    expect(screen.getByRole('button', { name: 'Batal' })).toHaveFocus();
    rerender(
      <div>
        <button type="button">Pemicu</button>
        <ConfirmModal open={false} title="Hapus?" description="Yakin?" onConfirm={vi.fn()} onClose={vi.fn()} />
      </div>,
    );
    expect(trigger).toHaveFocus();
  });

  it('menutup lewat Escape dan klik backdrop, tetapi tidak saat busy', () => {
    const onClose = vi.fn();
    const { rerender } = render(
      <ConfirmModal open title="Hapus?" description="Yakin?" onConfirm={vi.fn()} onClose={onClose} />,
    );
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('dialog'));
    expect(onClose).toHaveBeenCalledTimes(2);

    rerender(
      <ConfirmModal open busy title="Hapus?" description="Yakin?" onConfirm={vi.fn()} onClose={onClose} />,
    );
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(screen.getByRole('dialog'));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('memanggil onConfirm saat tombol konfirmasi diklik', () => {
    const onConfirm = vi.fn();
    render(
      <ConfirmModal
        open
        title="Hapus?"
        description="Yakin?"
        confirmLabel="Ya, Hapus"
        onConfirm={onConfirm}
        onClose={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Ya, Hapus' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});
