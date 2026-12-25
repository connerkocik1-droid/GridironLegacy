import Nav from "@/components/Nav";
import FrontOffice from "@/components/front-office/FrontOffice";

export const metadata = { title: "Trades · Front Office · Pylon Fantasy" };

export default function FrontOfficeTradesPage() {
  return (
    <div style={{ minHeight: "var(--screen)" }}>
      <Nav current="/minigames" />
      <FrontOffice tab="trades" />
    </div>
  );
}
