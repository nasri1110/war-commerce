import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { StarRating } from './StarRating';

describe('StarRating', () => {
  it('mode tampil memberi label aksesibel rating', () => {
    render(<StarRating value={4} />);
    expect(screen.getByRole('img', { name: 'Rating 4 dari 5' })).toBeInTheDocument();
  });

  it('mode pilih memanggil onChange dengan bintang yang diklik', () => {
    const onChange = vi.fn();
    render(<StarRating value={0} onChange={onChange} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Beri rating 5 dari 5' }));
    expect(onChange).toHaveBeenCalledWith(5);
    fireEvent.click(screen.getByRole('radio', { name: 'Beri rating 2 dari 5' }));
    expect(onChange).toHaveBeenCalledWith(2);
  });

  it('mode pilih menandai rating terpilih sebagai checked', () => {
    render(<StarRating value={3} onChange={() => {}} />);
    expect(screen.getByRole('radio', { name: 'Beri rating 3 dari 5' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('radio', { name: 'Beri rating 4 dari 5' })).toHaveAttribute('aria-checked', 'false');
  });
});
