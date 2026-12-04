# What the owner needs to do

Written Dec 4 2026. Everything that can be done in code has been done; this is what is left and needs a person.

## 1. Click through the app (about 40 minutes, the most valuable thing)

Nobody has used the app end to end yet, so real bugs may still be hiding. Use Chrome, once on a laptop and once on your phone. Note anything odd with a screenshot and what you pressed.

1. **Sign in.** `/admin-login`. You should go straight to the dashboard, never to a "complete business setup" form.
2. **Categories.** Menu: Products, then Categories. Add "Groceries". The list should load (it was broken until Dec 4: the database lacked two columns; fixed).
3. **Add a product.** Products, Add product. Name, pick the category (or "+ New category"), prices, a barcode (type it, or press Scan and point the phone at a real barcode). Save.
4. **Add stock.** Inventory, receive stock for that product at your branch (otherwise the POS shows it as unavailable).
5. **Phone menu.** Tap the menu icon, open a group, tap a link: the menu should close and the page change. Try the same on a laptop.
6. **Sell at the till.** `/cashier-login`, choose branch, scan or search the product, add, take cash, complete. Then check Sales and Reports show it.
7. **Online shop.** Settings, Online shop: choose colours, switch on "Shop is open to customers", Save. Open `/s/<your-slug>`, add the product to the cart, check out as a guest. Back in admin: Orders, confirm it, and check the stock went down.
8. **Dark mode.** Switch theme on a few pages (shop, checkout, POS, reports). Look for unreadable text.
9. **M-Pesa sale.** At the till, pick M-Pesa, type any code (optional), complete. Check the receipt shows the code and Payments lists it as M-Pesa.
10. **Delivery person.** Place an online order with delivery, confirm it, then Deliveries, View, enter a name and phone, Save. It should show in the table with a "Call" link.
11. **Shop contact.** Fill the phone and email in Online Shop Settings. The shop footer should show Call, WhatsApp and Email buttons.
12. **Customer account.** In the shop, create an account, save an address, log out and in. Five wrong passwords should lock the account for a while.

## 2. GitHub housekeeping (5 minutes)

- Repo, Settings, General, Pull Requests: tick **Automatically delete head branches**.
- Repo, Code, Branches: delete the old branches whose pull requests are merged (names starting `work/`, `feat/`, `fix/`, `pending/`). Keep `main`. Check `setup/myduka-foundation` first: it has commits that were added after its pull request merged.

## 3. Decisions only you can make

| Decision | My recommendation | What I need from you |
|---|---|---|
| Plan prices | Create paid plans in Super Admin, Plans (only Free exists). Limits on branches, staff and products are already enforced. | Names, monthly prices, limits. |
| Support contact | Fill in Super Admin, Settings. | A support email and phone. |
| Shop "Messages" | Done: the shop footer shows Call / WhatsApp / Email buttons from Online Shop Settings. Fill in the shop phone and email there. A full inbox is not built. | Tell me if a shop wants an inbox. |
| Delivery drivers | Done: on Deliveries, open an order and enter the delivery person's name and phone. No driver accounts or live tracking yet. | Tell me if a shop wants more. |
| Terms and Privacy | The text at `/terms` and `/privacy` is a draft. Have a Kenyan lawyer review it before real customers sign up. | The reviewed text. |
| Local development without the live backend | Use a second free Supabase project for testing. | Say go and I will document it. |

## 4. Switch on payments and email (when you are ready)

- **M-Pesa record keeping:** already works. Shops choose Cash or M-Pesa at the till and when recording an online order payment; no setup.
- **M-Pesa automatic checkout (each shop on its own Daraja credentials):** not built yet. To start it: (1) add a long random value as `MPESA_CREDENTIALS_KEY` in the `myduka-backend` Vercel project (Settings, Environment Variables); (2) create a sandbox app at developer.safaricom.co.ke and put its shortcode and passkey in Vercel variables too, never in chat; (3) tell me to go ahead.
- **Email:** create an SMTP account (Brevo, Resend or similar) and add to the `myduka-backend` Vercel project: `MAIL_SERVER`, `MAIL_PORT`, `MAIL_USERNAME`, `MAIL_PASSWORD`, `MAIL_USE_TLS`, `MAIL_DEFAULT_SENDER`. Invitations and support replies then send by email.

## 5. Optional

- Buy a USB or Bluetooth barcode scanner for the till. It works in every browser because it simply types the number (camera scanning works only in Chrome, Edge and Android).
- Supabase Pro adds leaked-password protection; skipped for now by choice.

## Already in place (no action)

Vercel variables for both projects are set (`DATABASE_URL`, `SUPABASE_*`, `CORS_ORIGINS`, `FRONTEND_URL`, `CUSTOMER_AUTH_SECRET`, `VITE_*`). All database migrations 0001 to 0018 are applied to the live Supabase project.
