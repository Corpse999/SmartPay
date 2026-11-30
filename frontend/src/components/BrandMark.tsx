/** SmartPay mark: two linked cards forming an S. Inherits color from `currentColor`. Source: public/brand/. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="204 264 616 496" className={className} aria-hidden="true" focusable="false">
      <g fill="currentColor" stroke="currentColor" strokeWidth="56" strokeLinejoin="round">
        <path d="M300 292H792V600L300 346Z" />
        <path d="M724 732H232V424L724 678Z" />
      </g>
    </svg>
  );
}
