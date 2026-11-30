import { Link } from "react-router-dom";
import LegalPage from "../components/LegalPage";

export default function About() {
  return (
    <LegalPage title="About MyDuka">
      <p>
        MyDuka helps shops run their business in one place: a point of sale for the counter, stock tracked
        batch by batch, staff and branches, reports, and an online shop where customers can browse and order.
      </p>
      <h2>For shop owners</h2>
      <p>
        Register your business, add your products and stock, invite your team, and publish an online shop at
        your own link. Orders arrive in your dashboard, and stock is held for each order until you confirm or
        cancel it.
      </p>
      <h2>For customers</h2>
      <p>
        Every shop on MyDuka is run by its own owner. You can order as a guest or create an account with a
        shop to save addresses and see your past orders. Payment is arranged with the shop, on delivery or at
        pickup.
      </p>
      <p>
        Are you a shop owner? <Link to="/business-register">Register your business</Link>.
      </p>
    </LegalPage>
  );
}
