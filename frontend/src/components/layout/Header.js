import Link from "next/link";
import Logo from "@/components/brand/Logo";

export default function Header() {
  return (
    <header className="nc-head">
      <div className="nc-head-in">
        <Link href="/" className="nc-logo" aria-label="NutriX home page">
          <Logo />
          NutriX
        </Link>
        <Link href="/" className="nc-back">
          ← Back to the plate
        </Link>
      </div>
    </header>
  );
}
