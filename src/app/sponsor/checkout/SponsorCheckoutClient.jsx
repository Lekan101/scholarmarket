"use client";

import React, { useState } from "react";
import { StrKey } from "@stellar/stellar-sdk";
import BulkAddressInput from "./BulkAddressInput";
import GasEstimator from "./GasEstimator";
import "./checkout.css";
import useConfirm from "@/hooks/useConfirm";
import { useToast } from "@/hooks/useToast";

export default function SponsorCheckoutClient({ feeStroops }) {
  const [addresses, setAddresses] = useState([]);
  const [valid, setValid] = useState(false);
  const [gasInfo, setGasInfo] = useState({ totalTx: 0, gasCost: 0 });
  const [submitting, setSubmitting] = useState(false);
  const { confirm, dialog } = useConfirm();
  const toast = useToast();

  const handleAddressesChange = (list) => {
    setAddresses(list);
    const allValid = list.every((address) => StrKey.isValidEd25519PublicKey(address.trim()));
    setValid(allValid && list.length > 0);
    const totalTx = list.length;
    const gasCost = totalTx * (feeStroops / 10_000_000);
    setGasInfo({ totalTx, gasCost });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!valid) return;
    const confirmed = await confirm({
      title: "Confirm sponsorship",
      description: `Sponsor ${addresses.length} students. Estimated gas: ${gasInfo.gasCost} XLM`,
      confirmLabel: "Sponsor",
    });
    if (!confirmed) return;
    setSubmitting(true);
    try {
      toast.show({
        title: "Sponsorship unavailable",
        message: "Transaction signing and sponsorship submission are not connected yet.",
        type: "info",
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="sponsor-checkout">
      {dialog}
      <h2 className="title">Sponsor a Student - Scholarship Checkout</h2>
      <form onSubmit={handleSubmit} className="checkout-form">
        <BulkAddressInput onChange={handleAddressesChange} />
        <GasEstimator totalTx={gasInfo.totalTx} gasCost={gasInfo.gasCost} />
        <button type="submit" className="submit-btn" disabled={!valid || submitting}>
          Confirm Sponsorship
        </button>
      </form>
    </section>
  );
}
