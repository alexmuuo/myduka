import { useState } from "react";
import ThemeSwitcher from "./ThemeSwitcher";
import "./AuthLayout.css";

/*
  One shell for the sign-in style pages (platform admin, cashier, staff
  invitation). It supplies the page, card, brand, heading and footer; the
  helpers below supply form fields so every page behaves and looks alike.
*/
export default function AuthLayout({
  logo = "M",
  brand = "MyDuka",
  tagline,
  heading,
  description,
  note,
  footer,
  wide = false,
  children,
}) {
  return (
    <div className="auth-page">
      <div className="auth-decoration one" />
      <div className="auth-decoration two" />

      <div className="auth-theme">
        <ThemeSwitcher />
      </div>

      <div className={"auth-container" + (wide ? " wide" : "")}>
        <div className="auth-card">
          <div className="auth-brand">
            <div className="auth-logo" aria-hidden="true">{logo}</div>
            <h1>{brand}</h1>
            {tagline && <p>{tagline}</p>}
          </div>

          {(heading || description) && (
            <div className="auth-heading">
              {heading && <h2>{heading}</h2>}
              {description && <p>{description}</p>}
            </div>
          )}

          {children}

          {note && <div className="auth-note">{note}</div>}
          {footer && <div className="auth-footer">{footer}</div>}
        </div>
      </div>
    </div>
  );
}

export function AuthAlert({ tone = "error", children }) {
  return (
    <div
      className={"auth-alert " + tone}
      role={tone === "error" ? "alert" : "status"}
    >
      {children}
    </div>
  );
}

export function AuthField({ id, label, children }) {
  return (
    <div className="auth-field">
      <label htmlFor={id}>{label}</label>
      {children}
    </div>
  );
}

export function AuthInput({ id, ...props }) {
  return <input id={id} className="auth-input" {...props} />;
}

export function AuthSelect({ id, children, ...props }) {
  return (
    <select id={id} className="auth-input" {...props}>
      {children}
    </select>
  );
}

export function PasswordInput({ id, ...props }) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="auth-password">
      <input
        id={id}
        className="auth-input"
        type={visible ? "text" : "password"}
        {...props}
      />
      <button
        type="button"
        className="auth-password-toggle"
        aria-label={visible ? "Hide password" : "Show password"}
        aria-pressed={visible}
        onClick={() => setVisible((previous) => !previous)}
      >
        {visible ? "Hide" : "Show"}
      </button>
    </div>
  );
}
