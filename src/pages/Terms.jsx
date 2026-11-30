import { Link } from "react-router-dom";
import LegalPage from "../components/LegalPage";

export default function Terms() {
  return (
    <LegalPage title="Terms of use" updated="30 November 2026">
      <p>By using MyDuka you agree to these terms.</p>
      <h2>The service</h2>
      <p>
        MyDuka provides software that lets businesses sell in person and online. Each shop is an independent
        business. When you place an order, your agreement to buy is with that shop, not with MyDuka.
      </p>
      <h2>Your account</h2>
      <ul>
        <li>Give accurate information and keep your password private.</li>
        <li>You are responsible for activity under your account.</li>
        <li>Shop owners are responsible for their staff accounts and for the products, prices and descriptions they publish.</li>
      </ul>
      <h2>Orders and payment</h2>
      <p>
        Prices, availability, delivery and payment (for example on delivery or at pickup) are set by the
        shop. A shop may confirm or decline an order, for example when an item is out of stock. Questions
        about an order should go to the shop.
      </p>
      <h2>Acceptable use</h2>
      <p>
        Do not misuse the service: no attempts to access other people's data, disrupt the platform, or sell
        goods that are illegal. We may suspend a business or account that breaks these terms; a suspended
        business's data is kept and restored if it is reactivated.
      </p>
      <h2>Availability</h2>
      <p>
        We work to keep MyDuka running but cannot promise it will always be available or error-free. To the
        extent the law allows, MyDuka is not liable for losses caused by interruptions or by a shop's own
        actions.
      </p>
      <h2>Privacy and changes</h2>
      <p>
        How we handle personal information is explained in the <Link to="/privacy">privacy policy</Link>. If
        these terms change, the date above changes with them.
      </p>
    </LegalPage>
  );
}
