import { getFlag } from "@/lib/features/flags";
import { calculateDynamicFee } from "@/lib/stellar/checkoutService";
import SponsorCheckoutClient from "./SponsorCheckoutClient";
import "./checkout.css";

export default async function SponsorCheckoutPage() {
  let enabled = false;
  try {
    enabled = await getFlag("sponsor_checkout");
  } catch {
    enabled = false;
  }

  if (!enabled) {
    return (
      <section className="sponsor-checkout">
        <h2 className="title">Sponsor a Student - Scholarship Checkout</h2>
        <p>Coming soon. Sponsor checkout is not currently available.</p>
      </section>
    );
  }

  let feeStroops = null;
  try {
    ({ feeStroops } = await calculateDynamicFee());
  } catch {
    feeStroops = null;
  }

  if (!feeStroops) {
    return (
      <section className="sponsor-checkout">
        <h2 className="title">Sponsor a Student - Scholarship Checkout</h2>
        <p>Coming soon. Sponsorship fees are temporarily unavailable.</p>
      </section>
    );
  }

  return <SponsorCheckoutClient feeStroops={feeStroops} />;
}
