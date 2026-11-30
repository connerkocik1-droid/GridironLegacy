import Nav from "@/components/Nav";
import SeasonSchedule from "@/components/SeasonSchedule";

export const metadata = { title: "Schedule · Pylon Fantasy" };

export default function SchedulePage() {
  return (
    <div style={{ minHeight: "var(--screen)" }}>
      <Nav current="/schedule" />
      <SeasonSchedule />
    </div>
  );
}
