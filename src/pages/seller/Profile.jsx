import { useCallback, useEffect, useState } from "react";
import api from "../../api/api";
import { supabase } from "../../supabaseClient";

const styles = `
.md-profile {
  width: 100%;
  color: var(--text-primary, #172033);
  padding-bottom: 30px;
}

.md-profile * {
  box-sizing: border-box;
}

.md-profile .profile-header {
  margin-bottom: 23px;
}

.md-profile .profile-header h1 {
  font-size: 25px;
  font-weight: 750;
  letter-spacing: -.6px;
  margin: 0 0 7px;
}

.md-profile .profile-header p {
  color: var(--text-secondary, #64748b);
  font-size: 14px;
  margin: 0;
}

.md-profile .profile-notice {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 15px;
  border: 1px solid var(--danger);
  background: var(--danger-bg);
  color: var(--danger);
  border-radius: 12px;
  margin-bottom: 22px;
}

.md-profile .notice-icon {
  font-size: 18px;
}

.md-profile .profile-notice strong {
  display: block;
  font-size: 13px;
  margin-bottom: 4px;
}

.md-profile .profile-notice p {
  margin: 0;
  font-size: 12px;
  line-height: 1.6;
}

.md-profile .profile-layout {
  display: grid;
  grid-template-columns: 290px minmax(0, 1fr);
  gap: 20px;
  align-items: start;
}

.md-profile .profile-card,
.md-profile .profile-section {
  background: var(--surface-color, #fff);
  border: 1px solid var(--border-color, #e2e8f0);
  border-radius: 14px;
  overflow: hidden;
}

.md-profile .profile-card {
  padding: 24px 20px;
  text-align: center;
}

.md-profile .avatar-wrap {
  position: relative;
  width: 100px;
  height: 100px;
  margin: 0 auto 15px;
}

.md-profile .avatar {
  width: 100px;
  height: 100px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: var(--surface-secondary, #e2e8f0);
  color: var(--text-primary, #334155);
  font-size: 32px;
  font-weight: 750;
  overflow: hidden;
}

.md-profile .avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.md-profile .avatar-edit {
  position: absolute;
  right: 0;
  bottom: 0;
  width: 31px;
  height: 31px;
  border: 2px solid var(--surface-color, #fff);
  border-radius: 50%;
  background: var(--accent-color, #635bff);
  color: #fff;
  display: grid;
  place-items: center;
  cursor: pointer;
  font-size: 14px;
}

.md-profile .profile-card h2 {
  font-size: 17px;
  margin: 0 0 5px;
}

.md-profile .profile-card .profile-email {
  color: var(--text-secondary, #64748b);
  font-size: 12px;
  overflow-wrap: anywhere;
}

.md-profile .role-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 11px;
  border-radius: 30px;
  background: var(--surface-secondary, #f1f5f9);
  color: var(--text-secondary, #64748b);
  font-size: 11px;
  font-weight: 700;
  margin-top: 13px;
}

.md-profile .profile-card-divider {
  border: 0;
  border-top: 1px solid var(--border-color, #e2e8f0);
  margin: 20px 0;
}

.md-profile .profile-card-info {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  text-align: left;
  margin-bottom: 15px;
  font-size: 11px;
}

.md-profile .profile-card-info:last-child {
  margin-bottom: 0;
}

.md-profile .profile-card-info span:first-child {
  color: var(--text-secondary, #64748b);
}

.md-profile .profile-card-info span:last-child {
  font-weight: 650;
  text-align: right;
}

.md-profile .profile-main {
  min-width: 0;
}

.md-profile .profile-section {
  margin-bottom: 18px;
}

.md-profile .section-heading {
  padding: 19px 20px;
  border-bottom: 1px solid var(--border-color, #e2e8f0);
}

.md-profile .section-heading h2 {
  font-size: 15px;
  font-weight: 750;
  margin: 0 0 5px;
}

.md-profile .section-heading p {
  color: var(--text-secondary, #64748b);
  font-size: 12px;
  margin: 0;
  line-height: 1.5;
}

.md-profile .section-body {
  padding: 20px;
}

.md-profile .form-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 17px;
}

.md-profile .field {
  min-width: 0;
}

.md-profile .field.full {
  grid-column: 1 / -1;
}

.md-profile .field label {
  display: block;
  color: var(--text-primary, #334155);
  font-size: 12px;
  font-weight: 650;
  margin-bottom: 7px;
}

.md-profile .field input,
.md-profile .field select {
  width: 100%;
  border: 1px solid var(--border-color, #cbd5e1);
  background: var(--surface-color, #fff);
  color: var(--text-primary, #172033);
  border-radius: 9px;
  padding: 11px 12px;
  font-size: 13px;
  outline: none;
}

.md-profile .field input:focus,
.md-profile .field select:focus {
  border-color: var(--accent-color, #635bff);
  box-shadow: 0 0 0 3px rgba(var(--primary-rgb), .10);
}

.md-profile .field input:disabled {
  background: var(--surface-secondary, #f8fafc);
  color: var(--text-secondary, #64748b);
  cursor: not-allowed;
}

.md-profile .field-hint {
  color: var(--text-secondary, #64748b);
  font-size: 11px;
  margin-top: 6px;
  line-height: 1.5;
}

.md-profile .section-footer {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  gap: 12px;
  padding: 15px 20px;
  border-top: 1px solid var(--border-color, #e2e8f0);
}

.md-profile .save-message {
  color: var(--success);
  font-size: 12px;
  font-weight: 650;
  margin-right: auto;
}

.md-profile .btn {
  border: 1px solid var(--border-color, #cbd5e1);
  background: var(--surface-color, #fff);
  color: var(--text-primary, #172033);
  border-radius: 9px;
  padding: 10px 15px;
  font-size: 12px;
  font-weight: 650;
  cursor: pointer;
}

.md-profile .btn-primary {
  border-color: var(--accent-color, #635bff);
  background: var(--accent-color, #635bff);
  color: var(--text-inverse);
}

.md-profile .btn:disabled {
  opacity: .5;
  cursor: not-allowed;
}

.md-profile .security-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 15px;
  padding: 15px 0;
  border-bottom: 1px solid var(--border-color, #e2e8f0);
}

.md-profile .security-row:first-child {
  padding-top: 0;
}

.md-profile .security-row:last-child {
  border-bottom: 0;
  padding-bottom: 0;
}

.md-profile .security-info strong {
  display: block;
  font-size: 13px;
  margin-bottom: 5px;
}

.md-profile .security-info p {
  color: var(--text-secondary, #64748b);
  font-size: 11px;
  line-height: 1.5;
  margin: 0;
}

.md-profile .security-status {
  font-size: 11px;
  color: var(--text-secondary, #64748b);
  white-space: nowrap;
}

.md-profile .profile-danger {
  border: 1px solid #fecaca;
  background: #fff7f7;
  border-radius: 11px;
  padding: 16px;
}

.md-profile .profile-danger strong {
  display: block;
  color: #b91c1c;
  font-size: 13px;
  margin-bottom: 5px;
}

.md-profile .profile-danger p {
  color: #991b1b;
  font-size: 11px;
  line-height: 1.6;
  margin: 0;
}

@media (max-width: 850px) {
  .md-profile .profile-layout {
    grid-template-columns: 1fr;
  }

  .md-profile .profile-card {
    display: grid;
    grid-template-columns: auto 1fr;
    text-align: left;
    align-items: center;
    gap: 0 18px;
  }

  .md-profile .avatar-wrap {
    grid-row: span 3;
    margin: 0;
  }

  .md-profile .profile-card-divider,
  .md-profile .profile-card-info {
    display: none;
  }
}

@media (max-width: 540px) {
  .md-profile .form-grid {
    grid-template-columns: 1fr;
  }

  .md-profile .field.full {
    grid-column: auto;
  }

  .md-profile .section-body {
    padding: 15px;
  }

  .md-profile .section-heading {
    padding: 16px;
  }

  .md-profile .profile-header h1 {
    font-size: 22px;
  }

  .md-profile .profile-card {
    padding: 17px;
  }

  .md-profile .avatar-wrap,
  .md-profile .avatar {
    width: 75px;
    height: 75px;
  }

  .md-profile .avatar {
    font-size: 25px;
  }
}
`;

const ROLE_LABELS = {
  owner: "Business Owner",
  admin: "Administrator",
  manager: "Manager",
  cashier: "Cashier",
};

const splitName = (fullName) => {
  const parts = String(fullName || "").trim().split(/\s+/).filter(Boolean);

  return {
    firstName: parts[0] || "",
    lastName: parts.slice(1).join(" "),
  };
};

export default function Profile() {
  const [profile, setProfile] = useState({
    firstName: "",
    lastName: "",
    email: "",
    phone: "",
    createdAt: "",
  });
  const [role, setRole] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [message, setMessage] = useState({ type: "", text: "" });

  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [changingPassword, setChangingPassword] = useState(false);
  const [passwordMessage, setPasswordMessage] = useState({ type: "", text: "" });

  const loadProfile = useCallback(async () => {
    setLoading(true);
    setLoadError("");

    try {
      const { data } = await api.get("/profile/me");
      const loaded = data?.profile || {};

      setProfile({
        ...splitName(loaded.full_name),
        email: loaded.email || "",
        phone: loaded.phone || "",
        createdAt: loaded.created_at || "",
      });

      const businessId = localStorage.getItem("mydukaBusinessId");

      if (businessId) {
        try {
          const response = await api.get("/businesses");
          const current = (response.data?.businesses || []).find(
            (item) => String(item.id) === String(businessId)
          );

          setRole(current?.role || "");
        } catch {
          setRole("");
        }
      }
    } catch (error) {
      setLoadError(
        error?.response?.data?.message ||
          "Could not load your profile. Please try again."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  const update = (field, value) => {
    setProfile((current) => ({ ...current, [field]: value }));
    setMessage({ type: "", text: "" });
  };

  const fullName = [profile.firstName, profile.lastName]
    .filter(Boolean)
    .join(" ");

  const initials = fullName
    ? fullName
        .split(" ")
        .map((part) => part[0])
        .join("")
        .slice(0, 2)
        .toUpperCase()
    : "U";

  const saveProfile = async (event) => {
    event.preventDefault();

    if (!profile.firstName.trim()) {
      setMessage({ type: "error", text: "Please enter your first name." });
      return;
    }

    setSaving(true);
    setMessage({ type: "", text: "" });

    try {
      const { data } = await api.patch("/profile/me", {
        full_name: fullName,
        phone: profile.phone.trim() || null,
      });

      const saved = data?.profile || {};

      setProfile((current) => ({
        ...current,
        ...splitName(saved.full_name ?? fullName),
        phone: saved.phone ?? current.phone,
      }));
      setMessage({ type: "success", text: "Profile saved." });
    } catch (error) {
      setMessage({
        type: "error",
        text:
          error?.response?.data?.message ||
          "Could not save your profile. Please try again.",
      });
    } finally {
      setSaving(false);
    }
  };

  const changePassword = async (event) => {
    event.preventDefault();

    if (password.length < 8) {
      setPasswordMessage({
        type: "error",
        text: "Use at least 8 characters.",
      });
      return;
    }

    if (password !== confirmPassword) {
      setPasswordMessage({
        type: "error",
        text: "The two passwords do not match.",
      });
      return;
    }

    setChangingPassword(true);
    setPasswordMessage({ type: "", text: "" });

    const { error } = await supabase.auth.updateUser({ password });

    if (error) {
      setPasswordMessage({ type: "error", text: error.message });
    } else {
      setPassword("");
      setConfirmPassword("");
      setPasswordMessage({ type: "success", text: "Password updated." });
    }

    setChangingPassword(false);
  };

  const memberSince = profile.createdAt
    ? new Date(profile.createdAt).toLocaleDateString("en-KE", {
        year: "numeric",
        month: "long",
      })
    : "—";

  const roleLabel = ROLE_LABELS[role] || "Team member";

  return (
    <div className="md-profile">
      <style>{styles}</style>

      <div className="profile-header">
        <h1>My Profile</h1>
        <p>Manage your personal information and account details.</p>
      </div>

      {loadError && (
        <div className="profile-notice" role="alert">
          <div className="notice-icon">ⓘ</div>
          <div>
            <strong>Something went wrong</strong>
            <p>{loadError}</p>
          </div>
        </div>
      )}

      <div className="profile-layout">
        <aside className="profile-card">
          <div className="avatar-wrap">
            <div className="avatar">{initials}</div>
          </div>

          <h2>{loading ? "Loading…" : fullName || "Your name"}</h2>

          <div className="profile-email">
            {profile.email || "No email added"}
          </div>

          <div className="role-badge">◈ {roleLabel}</div>

          <hr className="profile-card-divider" />

          <div className="profile-card-info">
            <span>Your role here</span>
            <span>{roleLabel}</span>
          </div>

          <div className="profile-card-info">
            <span>Member since</span>
            <span>{memberSince}</span>
          </div>
        </aside>

        <main className="profile-main">
          <section className="profile-section">
            <div className="section-heading">
              <h2>Personal information</h2>
              <p>
                Update the personal details associated with your
                MyDuka account.
              </p>
            </div>

            <form onSubmit={saveProfile}>
              <div className="section-body">
                <div className="form-grid">
                  <div className="field">
                    <label htmlFor="profile-firstName">First name</label>
                    <input
                      id="profile-firstName"
                      value={profile.firstName}
                      onChange={(event) =>
                        update("firstName", event.target.value)
                      }
                      placeholder="Enter first name"
                      disabled={loading}
                      required
                    />
                  </div>

                  <div className="field">
                    <label htmlFor="profile-lastName">Last name</label>
                    <input
                      id="profile-lastName"
                      value={profile.lastName}
                      onChange={(event) =>
                        update("lastName", event.target.value)
                      }
                      placeholder="Enter last name"
                      disabled={loading}
                    />
                  </div>

                  <div className="field">
                    <label htmlFor="profile-email">Email address</label>
                    <input
                      id="profile-email"
                      type="email"
                      value={profile.email}
                      readOnly
                      disabled
                    />
                    <div className="field-hint">
                      This is your sign-in email and cannot be changed here.
                    </div>
                  </div>

                  <div className="field">
                    <label htmlFor="profile-phone">Phone number</label>
                    <input
                      id="profile-phone"
                      type="tel"
                      value={profile.phone}
                      onChange={(event) =>
                        update("phone", event.target.value)
                      }
                      placeholder="+254..."
                      maxLength={30}
                      disabled={loading}
                    />
                  </div>
                </div>
              </div>

              <div className="section-footer">
                {message.text && (
                  <span
                    className="save-message"
                    role="status"
                    style={
                      message.type === "error"
                        ? { color: "var(--danger)" }
                        : undefined
                    }
                  >
                    {message.text}
                  </span>
                )}

                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={loading || saving}
                >
                  {saving ? "Saving…" : "Save profile"}
                </button>
              </div>
            </form>
          </section>

          <section className="profile-section">
            <div className="section-heading">
              <h2>Change password</h2>
              <p>Choose a new password for signing in to MyDuka.</p>
            </div>

            <form onSubmit={changePassword}>
              <div className="section-body">
                <div className="form-grid">
                  <div className="field">
                    <label htmlFor="profile-new-password">
                      New password
                    </label>
                    <input
                      id="profile-new-password"
                      type="password"
                      autoComplete="new-password"
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      minLength={8}
                    />
                  </div>

                  <div className="field">
                    <label htmlFor="profile-confirm-password">
                      Confirm new password
                    </label>
                    <input
                      id="profile-confirm-password"
                      type="password"
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(event) =>
                        setConfirmPassword(event.target.value)
                      }
                      minLength={8}
                    />
                  </div>
                </div>
              </div>

              <div className="section-footer">
                {passwordMessage.text && (
                  <span
                    className="save-message"
                    role="status"
                    style={
                      passwordMessage.type === "error"
                        ? { color: "var(--danger)" }
                        : undefined
                    }
                  >
                    {passwordMessage.text}
                  </span>
                )}

                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={changingPassword || !password}
                >
                  {changingPassword ? "Updating…" : "Update password"}
                </button>
              </div>
            </form>
          </section>
        </main>
      </div>
    </div>
  );
}
