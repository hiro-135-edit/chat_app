import { Link2 } from "lucide-react";

export default function BrandLogo() {
  return (
    <span className="brand-logo">
      <span className="brand-mark">
        <Link2 size={38} strokeWidth={2.8} aria-hidden="true" />
      </span>
      <span>ツナガル</span>
    </span>
  );
}
