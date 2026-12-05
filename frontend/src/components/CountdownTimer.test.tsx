import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CountdownTimer } from './CountdownTimer';

describe('CountdownTimer', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-05T10:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('menampilkan sisa waktu dalam format HH:MM:SS', () => {
    render(<CountdownTimer targetIso="2026-12-05T11:02:03.000Z" />);
    expect(screen.getByText('01')).toBeInTheDocument();
    expect(screen.getByText('02')).toBeInTheDocument();
    expect(screen.getByText('03')).toBeInTheDocument();
  });

  it('menampilkan label bila diberikan', () => {
    render(<CountdownTimer targetIso="2026-12-05T11:00:00.000Z" label="War dimulai dalam" />);
    expect(screen.getByText('War dimulai dalam')).toBeInTheDocument();
  });

  it('berkurang setiap detik', () => {
    render(<CountdownTimer targetIso="2026-12-05T10:00:05.000Z" />);
    expect(screen.getByText('05')).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(screen.getByText('03')).toBeInTheDocument();
  });

  it('memanggil onExpire saat waktu habis', () => {
    const onExpire = vi.fn();
    render(<CountdownTimer targetIso="2026-12-05T10:00:02.000Z" onExpire={onExpire} />);
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(onExpire).toHaveBeenCalled();
  });

  it('menampilkan 00:00:00 bila target sudah lewat', () => {
    render(<CountdownTimer targetIso="2026-12-05T09:00:00.000Z" />);
    expect(screen.getAllByText('00')).toHaveLength(3);
  });

  it('onExpire hanya dipanggil sekali meski waktu terus berjalan setelah habis', () => {
    const onExpire = vi.fn();
    render(<CountdownTimer targetIso="2026-12-05T10:00:02.000Z" onExpire={onExpire} />);
    act(() => {
      vi.advanceTimersByTime(10000);
    });
    expect(onExpire).toHaveBeenCalledTimes(1);
  });

  it('target tidak valid menampilkan 00:00:00, bukan NaN', () => {
    render(<CountdownTimer targetIso="bukan-tanggal" />);
    expect(screen.getAllByText('00')).toHaveLength(3);
    expect(screen.queryByText(/NaN/)).not.toBeInTheDocument();
  });
});
