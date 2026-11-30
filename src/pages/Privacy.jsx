import LegalPage from "../components/LegalPage";

export default function Privacy() {
  return (
    <LegalPage title="Privacy policy" updated="30 November 2026">
      <p>
        This explains what personal information MyDuka handles and why. MyDuka is a platform: each shop that
        uses it decides how it deals with its own customers, and MyDuka stores the information on the shop's
        behalf.
      </p>
      <h2>What we collect</h2>
      <ul>
        <li>Account details: your name, email address, phone number and a password (stored in a protected, one-way form).</li>
        <li>Order details: the items you order, delivery address, delivery instructions and the order history with that shop.</li>
        <li>For shop staff: your role in the business and a record of important actions, so owners can see who did what.</li>
      </ul>
      <h2>How it is used</h2>
      <ul>
        <li>To let a shop receive, prepare and deliver your order and contact you about it.</li>
        <li>To keep your account, saved addresses and order history.</li>
        <li>To keep the platform secure and to investigate misuse.</li>
      </ul>
      <p>We do not sell your personal information or use it for advertising.</p>
      <h2>Who can see it</h2>
      <p>
        The shop you order from can see your name, contact details and orders with that shop. It cannot see
        your activity with other shops. MyDuka platform administrators can access account and business
        records when needed to run and protect the service. Information is stored with our hosting and
        database providers, who handle it only to provide the service.
      </p>
      <h2>Keeping it safe</h2>
      <p>
        Passwords are never stored in readable form, password-reset links work once and expire after one
        hour, and each business can only reach its own records.
      </p>
      <h2>Your choices</h2>
      <p>
        You can ask the shop to correct or delete your information, and you can choose not to create an
        account when the shop allows guest orders. Information a shop must keep for its own records, such as
        completed orders, may be kept as the law requires.
      </p>
      <h2>Changes</h2>
      <p>If this policy changes, the date above changes with it.</p>
    </LegalPage>
  );
}
