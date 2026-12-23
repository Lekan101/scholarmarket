"use client";

import BottomSheet from "@/components/ui/BottomSheet";
import { FaTimes } from "react-icons/fa";
import Image from "next/image";

export default function ConnectWalletModal({ isOpen, onClose }) {
	const wallets = [
		{
			name: "MetaMask",
			icon: "/images/metamask.png",
		},
		{
			name: "Phantom",
			icon: "/images/phantom.png",
		},
		{
			name: "Coinbase Wallet",
			icon: "/images/coinbase.png",
		},
		{
			name: "Other Wallets",
			icon: "/images/walletconnect.png",
		},
	];

	return (
        <BottomSheet isOpen={isOpen} onClose={onClose} title="Connect wallet" hideHeader>
						<div className="bg-white rounded-2xl shadow-lg w-[90%] max-w-sm p-6 relative">
							{/* Close Button */}
							<button
								onClick={onClose}
                                aria-label="Close wallet dialog"
								className="absolute top-4 right-4 text-gray-400 hover:text-gray-600"
							>
								<FaTimes />
							</button>

							{/* Header */}
							<h2 className="text-lg font-bold text-gray-900 mb-1 text-center">
								Connect Wallet
							</h2>
							<p className="text-sm text-gray-500 mb-6 text-center">
								Get started by connecting your preferred wallet below.
							</p>

							{/* Wallet Options */}
							<div className="space-y-3">
								{wallets.map((wallet, i) => (
									<button
										key={i}
										className="flex justify-between items-center w-full border border-gray-200 hover:border-blue-500 hover:bg-blue-50 transition-all rounded-lg py-2.5 px-4"
									>
										<div className="flex items-center gap-3">
											<Image
												src={wallet.icon}
												alt={wallet.name}
												width={26}
												height={26}
											/>
											<span className="font-medium text-sm text-gray-800">
												{wallet.name}
											</span>
										</div>
										<span className="text-gray-400">→</span>
									</button>
								))}
							</div>

							{/* No Wallet Option */}
							<div className="flex items-center gap-2 mt-5 text-xs text-gray-500 justify-center">
								<input type="checkbox" />
								<label>I don’t have a wallet</label>
							</div>
						</div>
        </BottomSheet>
	);
}
