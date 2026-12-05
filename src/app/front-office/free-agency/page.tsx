import Nav from "@/components/Nav";
import FrontOffice from "@/components/front-office/FrontOffice";

export const metadata = { title: "Free agency · Front Office · Pylon Fantasy" };

export default function FrontOfficeFreeAgencyPage() {
  return (
    <div style={{ minHeight: "var(--screen)" }}>
      <Nav current="/minigames" />
      <FrontOffice tab="freeAgency" />
    </div>
  );
}
