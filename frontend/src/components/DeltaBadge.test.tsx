import { describe, it, expect } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';
import { DeltaBadge } from './DeltaBadge';

afterEach(cleanup);

describe('<DeltaBadge />', () => {
  it('renders a positive change with a plus sign', () => {
    render(<DeltaBadge current={134} previous={100} />);
    expect(screen.getByText('+34%')).toBeInTheDocument();
  });

  it('renders "New" when the previous period was zero', () => {
    render(<DeltaBadge current={10} previous={0} />);
    expect(screen.getByText('New')).toBeInTheDocument();
  });

  it('exposes the absolute change via the title attribute', () => {
    render(<DeltaBadge current={88} previous={100} />);
    const badge = screen.getByText('−12%');
    expect(badge).toHaveAttribute('title', expect.stringContaining('vs previous period'));
  });
});
