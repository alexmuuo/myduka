import SuperAdminShell from "../../components/superadmin/SuperAdminShell";
import { useTheme } from "../../context/ThemeContext";

// Platform-wide settings do not exist yet; the one setting that does is how
// this screen looks for the signed-in admin (stored in this browser).

const CHOICES = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "Match my device" },
];

export default function SuperAdminSettings() {
  const { themePreference, setTheme } = useTheme();

  return (
    <SuperAdminShell title="Settings" subtitle="How this screen looks for you. There are no platform-wide settings yet.">
      <section className="sa-card">
        <h2>Appearance</h2>
        <div role="group" aria-label="Theme" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {CHOICES.map((choice) => (
            <button
              key={choice.value}
              type="button"
              className={`sa-btn ${themePreference === choice.value ? "primary" : ""}`}
              aria-pressed={themePreference === choice.value}
              onClick={() => setTheme(choice.value)}
            >
              {choice.label}
            </button>
          ))}
        </div>
      </section>
    </SuperAdminShell>
  );
}
