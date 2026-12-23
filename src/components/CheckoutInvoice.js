'use client';

import React, { useState, useEffect } from 'react';
import { validateCheckoutBalance } from '@/lib/stellar/checkoutService';
import PromoInput from '@/components/PromoInput';

/**
 * CheckoutInvoice — displays a breakdown of cart totals with optional promo discount,
 * and validates the user's Stellar balance before allowing checkout.
 */
export default function CheckoutInvoice({
  walletAddress,
  subtotal,
  estimatedFees,
  promoCode,
  onPromoApply,
  onPromoRemove,
  onConfirm,
  disabled = false,
}) {
  const handlePrint = () => {
    window.print();
  };
  const [balanceStatus, setBalanceStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [voucherOpen, setVoucherOpen] = useState(false);
  const [voucherCode, setVoucherCode] = useState('');
  const [voucherStatus, setVoucherStatus] = useState('idle');
  const [voucherMessage, setVoucherMessage] = useState('');
  const [voucher, setVoucher] = useState(null);

  // Calculate pricing based on promos
  const discountPercent = promoCode?.discountPercent || 0;
  const discountAmount = subtotal * (discountPercent / 100);
  const discountedSubtotal = Math.max(0, subtotal - discountAmount);
  const subsidyPercent = voucher?.subsidyPercent || 0;
  const institutionalSubsidy = discountedSubtotal * (subsidyPercent / 100);
  const subsidizedSubtotal = Math.max(0, discountedSubtotal - institutionalSubsidy);
  const fullScholarship = subsidyPercent >= 100;
  const grandTotal = fullScholarship ? 0 : subsidizedSubtotal + estimatedFees;

  const discountedCreatorSplit = discountedSubtotal * 0.9;
  const discountedPlatformSplit = discountedSubtotal * 0.1;

  // Validate balance whenever pricing or wallet changes
  useEffect(() => {
    async function checkBalance() {
      if (!walletAddress || fullScholarship) {
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const status = await validateCheckoutBalance({ 
          walletAddress, 
          totalPrice: discountedSubtotal, 
          estimatedGas: estimatedFees 
        });
        setBalanceStatus(status);
      } catch (err) {
        console.error("Failed to check balance", err);
      } finally {
        setLoading(false);
      }
    }
    checkBalance();
  }, [walletAddress, discountedSubtotal, estimatedFees, fullScholarship]);

  const canCheckout = fullScholarship || balanceStatus?.hasEnough;
  const isButtonDisabled = disabled || !canCheckout || loading;

  async function validateVoucher() {
    if (!voucherCode.trim()) return;
    setVoucherStatus('loading');
    setVoucherMessage('');
    try {
      const response = await fetch('/api/verification/voucher', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: voucherCode.trim() }),
      });
      const data = await response.json();
      if (data.valid) {
        setVoucher(data);
        setVoucherStatus('success');
        setVoucherMessage(`${data.subsidyPercent}% institutional subsidy from ${data.sponsorName}`);
      } else {
        setVoucher(null);
        setVoucherStatus('error');
        setVoucherMessage(data.message || 'Invalid voucher code.');
      }
    } catch {
      setVoucher(null);
      setVoucherStatus('error');
      setVoucherMessage('Unable to validate voucher.');
    }
  }

  function removeVoucher() {
    setVoucher(null);
    setVoucherCode('');
    setVoucherStatus('idle');
    setVoucherMessage('');
  }

  return (
    <>
      <style>{`
        @media print {
          .no-print { display: none !important; }
          body { background: white; }
          .checkout-invoice { border: 1px solid #ccc; }
        }
      `}</style>
      <div className="checkout-invoice flex flex-col gap-2.5 text-xs text-slate-600 dark:text-slate-300 font-semibold border-b border-slate-200/60 dark:border-slate-800 pb-4">
      {/* Subtotal */}
      <div className="flex justify-between">
        <span className="text-slate-400">Notes Subtotal</span>
        <span className="font-bold text-slate-800 dark:text-slate-100">
          {subtotal.toFixed(2)} XLM
        </span>
      </div>

      {/* Discount line (only when promo applied) */}
      {discountAmount > 0 && (
        <div className="flex justify-between text-emerald-600 dark:text-emerald-400">
          <span className="flex items-center gap-1">
            <span className="text-[9px] bg-emerald-100 dark:bg-emerald-900/40 px-1.5 py-0.5 rounded font-bold uppercase">
              {promoCode.code}
            </span>
            Discount ({discountPercent}%)
          </span>
          <span className="font-bold">
            -{discountAmount.toFixed(2)} XLM
          </span>
        </div>
      )}

      {/* Network fee */}
      <div className="flex justify-between">
        <span className="text-slate-400">Est. Stellar Network Fee</span>
        <span className="font-bold text-slate-800 dark:text-slate-100">
          +{estimatedFees.toFixed(2)} XLM
        </span>
      </div>

      {/* Creator / Platform splits */}
      <div className="mt-1 flex flex-col gap-1 bg-blue-500/5 dark:bg-blue-500/10 px-3 py-2.5 rounded-lg border border-blue-200/20">
        <div className="flex justify-between text-[11px] text-blue-600 dark:text-blue-400 font-bold">
          <span>90% Creator Revenue Split</span>
          <span>{discountedCreatorSplit.toFixed(2)} XLM</span>
        </div>
        <div className="flex justify-between text-[11px] text-slate-500 dark:text-slate-400">
          <span>10% Platform Protocol Split</span>
          <span>{discountedPlatformSplit.toFixed(2)} XLM</span>
        </div>
      </div>

      {/* Promo code input */}
      <div className="mt-1">
        <PromoInput
          onApply={onPromoApply}
          onRemove={onPromoRemove}
          disabled={disabled || loading}
        />
      </div>

      <div className="mt-1 border border-slate-200/60 dark:border-slate-800 rounded-lg">
        <button
          type="button"
          className="w-full flex justify-between items-center px-3 py-2 text-left text-[11px] font-bold"
          onClick={() => setVoucherOpen((open) => !open)}
        >
          <span>Have a scholarship voucher?</span>
          <span>{voucherOpen ? '−' : '+'}</span>
        </button>
        {voucherOpen && (
          <div className="px-3 pb-3 flex flex-col gap-2">
            {voucher ? (
              <div className="rounded bg-emerald-50 dark:bg-emerald-900/20 p-2 text-emerald-700 dark:text-emerald-300">
                <div className="font-bold">{voucher.sponsorName}</div>
                <div>{voucherMessage}</div>
                <button type="button" className="underline mt-1" onClick={removeVoucher}>Remove voucher</button>
              </div>
            ) : (
              <>
                <div className="flex gap-2">
                  <input
                    value={voucherCode}
                    onChange={(event) => setVoucherCode(event.target.value)}
                    placeholder="Voucher code"
                    className="min-w-0 flex-1 rounded border px-2 py-1.5"
                    disabled={voucherStatus === 'loading'}
                  />
                  <button
                    type="button"
                    onClick={validateVoucher}
                    disabled={voucherStatus === 'loading' || !voucherCode.trim()}
                    className="rounded bg-blue-600 px-3 py-1.5 font-bold text-white"
                  >
                    {voucherStatus === 'loading' ? 'Checking…' : 'Apply'}
                  </button>
                </div>
                {voucherMessage && (
                  <div className={voucherStatus === 'error' ? 'text-red-600' : 'text-emerald-600'}>
                    {voucherMessage}
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {voucher && (
        <div className="mt-1 flex flex-col gap-1">
          <div className="flex justify-between">
            <span>Institutional Subsidy ({subsidyPercent}%)</span>
            <span>-{institutionalSubsidy.toFixed(3)} XLM</span>
          </div>
          {fullScholarship && (
            <div className="flex justify-between font-bold text-emerald-600">
              <span>Final Stellar/XLM due</span>
              <span>0.000 XLM</span>
            </div>
          )}
        </div>
      )}

      {/* Grand total */}
      <div className="flex justify-between items-baseline mt-1 pt-2 border-t border-slate-200/40 dark:border-slate-800/60">
        <span className="text-sm font-bold text-slate-800 dark:text-slate-100">
          Consolidated Total
        </span>
        <div className="flex flex-col items-end">
          {discountAmount > 0 && (
            <span className="text-[10px] text-slate-400 line-through">
              {subtotal.toFixed(3)} XLM
            </span>
          )}
          <span className="text-lg font-extrabold text-blue-600 dark:text-blue-400">
            {grandTotal.toFixed(3)} XLM
          </span>
        </div>
      </div>

      {/* Insufficient Balance Warning */}
      {!loading && balanceStatus && !canCheckout && (
        <div className="bg-red-50 dark:bg-red-900/20 border-l-4 border-red-500 p-3 mt-3 text-red-700 dark:text-red-400 rounded-r">
          <p className="font-bold text-sm">Insufficient Balance</p>
          <p className="mt-1">Your remaining balance ({balanceStatus.remainingBalance} XLM) is negative.</p>
          <p className="text-[11px] mt-2 opacity-90">
            Please fund your wallet via Friendbot or deposit more XLM to cover the total cost and gas fees before initiating checkout.
          </p>
        </div>
      )}

      {/* Action Buttons */}
      <div className="flex gap-2 mt-4">
        <button
          className={`flex-1 py-2.5 rounded-lg font-bold text-white transition-colors ${
            isButtonDisabled
              ? 'bg-slate-400 dark:bg-slate-700 cursor-not-allowed'
              : 'bg-blue-600 hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600'
          }`}
          disabled={isButtonDisabled}
          onClick={onConfirm}
        >
          {loading ? 'Checking Balance...' : 'Initiate Checkout'}
        </button>
        <button
          className="no-print px-3 py-2.5 rounded-lg font-bold text-slate-700 dark:text-slate-300 bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 transition-colors"
          onClick={handlePrint}
          title="Print this invoice"
        >
          🖨️
        </button>
      </div>
    </div>
    </>
  );
}