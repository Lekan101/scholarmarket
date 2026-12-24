"use client";

import MobileDrawer from "@/components/ui/MobileDrawer";
import Image from "next/image";
import Link from "next/link";
import { motion } from "framer-motion";
import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { formatAddress } from "@/utils/formatAddress";
import { WalletButton } from "./WalletBtn";
import { useWallet } from "@/hooks/useWallet";
import { useCart } from "@/hooks/useCart";
import ThemeToggle from "./ThemeToggle";
import { WalletStatus } from "@/providers/WalletProvider";
import { FaShoppingCart, FaExternalLinkAlt, FaCopy, FaCheck, FaPlug } from "react-icons/fa";
import { getExplorerAccountUrl, isMainnet, getNetworkName } from "@/lib/config/chain";
import NotificationCenter from "./notifications/NotificationCenter";
import NetworkMismatchBanner from "./NetworkMismatchBanner";

export default function Navbar() {
	const [menuOpen, setMenuOpen] = useState(false);
	const [scrolled, setScrolled] = useState(false);
	const router = useRouter();
	const { cartItems, setIsCartOpen } = useCart();
	const [copied, setCopied] = useState(false);

	const handleCopy = () => {
		if (address) {
			navigator.clipboard.writeText(address);
			setCopied(true);
			setTimeout(() => setCopied(false), 2000);
		}
	};

	const {
		address,
		isConnected,
		state,
		balances,
		disconnect,
		networkPassphrase,
	} = useWallet();
	const balance = balances?.snapshot?.native?.balance;
	const balanceSymbol = 'XLM';

	const networkName = getNetworkName(networkPassphrase);

	const handleDisconnect = async () => {
		try {
			await fetch('/api/auth/logout', { method: 'POST' });
		} catch {
			// Proceed with client-side disconnect even if server logout fails
		}
		await disconnect();
	};

	useEffect(() => {
		const handleScroll = () => {
			setScrolled(window.scrollY > 20);
		};
		window.addEventListener("scroll", handleScroll);
		return () => window.removeEventListener("scroll", handleScroll);
	}, []);

	return (
		<>
		<header 
			className={`fixed top-0 left-0 right-0 flex justify-center py-4 px-4 md:px-0 z-[100] transition-all duration-300 ${
				scrolled ? "bg-white/10 backdrop-blur-xl py-3" : "bg-transparent"
			}`}
		>
			<motion.nav
				ref={navRef}
				aria-label="Main navigation"
				initial={{ y: -40, opacity: 0 }}
				animate={{ y: 0, opacity: 1 }}
				transition={{ duration: 0.6, ease: "easeOut" }}
				className={`flex items-center justify-between w-full md:w-[90%] lg:w-[85%] max-w-6xl 
        ${scrolled ? "bg-white/90" : "bg-white/80"} backdrop-blur-lg border border-gray-200/50 rounded-full py-2.5 px-3 sm:px-6 lg:px-8 shadow-lg shadow-black/5 z-10 transition-all duration-300`}
			>
				{/* Logo */}
				<Link href="/" className="flex min-h-12 min-w-12 items-center gap-2.5 group">
					<div className="relative w-9 h-9 rounded-full overflow-hidden border-2 border-stellar-blue/20 group-hover:border-stellar-blue/50 transition-colors">
						<Image
							src="/logo.png"
							alt="ScholarMarket Logo"
							fill
							className="object-cover"
						/>
					</div>
					<div className="hidden sm:block text-xl font-bold tracking-tight text-stellar-dark">
						ScholarMarket<span className="text-stellar-blue">.</span>
					</div>
				</Link>

				{/* Desktop Menu */}
				<div className="hidden xl:flex items-center space-x-6 text-sm font-semibold text-gray-600">
					<Link
						href="/#howitworks"
						className="hover:text-stellar-blue transition-all duration-200"
					>
						How It Works
					</Link>
					<Link
						href="/marketplace"
						className="hover:text-stellar-blue transition-all duration-200"
					>
						Marketplace
					</Link>
					<Link href="/collections" className="text-sm font-semibold text-gray-700 hover:text-blue-600">Collections</Link>
					<Link
						href="https://edu-vault.gitbook.io/edu-vault-docs/"
						target="_blank"
						className="hover:text-stellar-blue transition-all duration-200"
					>
						Docs
					</Link>
				</div>

			{/* Actions */}
			<div className="flex items-center gap-1 sm:gap-4">
				<div className="hidden md:block">
					<ThemeToggle />
				</div>
				<NotificationCenter />
					{/* Shopping Cart Drawer Trigger */}
					<button
						onClick={() => setIsCartOpen(true)}
						type="button"
						aria-label={`Open cart, ${cartItems.length} ${cartItems.length === 1 ? "item" : "items"}`}
						className="relative p-2.5 bg-gray-150/40 hover:bg-gray-200/60 active:scale-95 rounded-full text-gray-700 hover:text-stellar-blue transition-all cursor-pointer flex items-center justify-center shrink-0 border border-gray-200/20"
						title="Open shopping cart"
					>
						<FaShoppingCart className="w-4 h-4" />
						{cartItems.length > 0 && (
							<span className="absolute -top-1 -right-1.5 bg-stellar-blue text-white font-extrabold text-[9px] w-4.5 h-4.5 rounded-full flex items-center justify-center border border-white">
								{cartItems.length}
							</span>
						)}
					</button>

					{isConnected && address ? (
						<div className="hidden md:flex items-center gap-4">
							{balance && (
								<div className="hidden lg:flex flex-col items-end">
									<span className="text-[10px] uppercase tracking-wider text-gray-400 font-bold">Balance</span>
									<span className="text-xs text-gray-900 font-bold">
										{parseFloat(balance).toFixed(2)} {balanceSymbol}
									</span>
								</div>
							)}

							<div className="relative group">
								<button
									onClick={() => router.push("/dashboard")}
									type="button"
									aria-label={`Open dashboard for ${formatAddress(address)}`}
									className="flex items-center gap-2 bg-stellar-dark text-white hover:bg-stellar-dark/90
																	text-sm font-bold py-2.5 px-5 rounded-full transition-all duration-300 shadow-md shadow-stellar-dark/10"
								>
									<div className="w-2 h-2 bg-green-400 rounded-full animate-pulse"></div>
									{formatAddress(address)}
								</button>

								<div className="absolute right-0 mt-3 w-48 bg-white rounded-2xl shadow-xl border border-gray-100 opacity-0 invisible group-hover:opacity-100 group-hover:visible group-focus-within:opacity-100 group-focus-within:visible transition-all duration-200 z-50 p-2 overflow-hidden">
									<div className="px-4 py-2 border-b border-gray-100 mb-1">
										<span className="text-xs font-bold text-gray-500 uppercase tracking-wider">Network</span>
										<div className="flex items-center gap-1.5 mt-0.5">
											<div className={`w-1.5 h-1.5 rounded-full ${isMainnet ? 'bg-blue-500' : 'bg-green-500'}`}></div>
											<span className="text-sm font-semibold text-gray-800">{networkName}</span>
										</div>
									</div>
									<button
										onClick={handleCopy}
										className="flex items-center justify-between w-full text-left px-4 py-2.5 text-sm text-gray-700 hover:bg-gray-50 rounded-xl transition-colors"
									>
										Copy Address
										{copied ? <FaCheck className="text-green-500" size={12} /> : <FaCopy className="text-gray-400" size={12} />}
									</button>
									<Link
										href="/dashboard"
										className="flex items-center px-4 py-2.5 text-sm text-gray-700 hover:bg-gray-50 rounded-xl transition-colors"
									>
										Dashboard
									</Link>
									<a
										href={getExplorerAccountUrl(address)}
										target="_blank"
										rel="noopener noreferrer"
										className="flex items-center px-4 py-2.5 text-sm text-gray-700 hover:bg-gray-50 rounded-xl transition-colors"
									>
										View on Explorer <FaExternalLinkAlt className="ml-1" size={10} />
									</a>
									<button
										onClick={handleDisconnect}
										className="flex items-center gap-2 w-full text-left px-4 py-2.5 text-sm text-red-600 hover:bg-red-50 rounded-xl transition-colors mt-1"
									>
										<FaPlug size={10} />
										Disconnect Wallet
									</button>
								</div>
							</div>
						</div>
					) : (
						<div className="hidden sm:block"><WalletButton /></div>
					)}

					{/* Mobile Menu Button */}
					<button
						type="button"
						className="md:hidden flex flex-col space-y-1.5 p-2"
						onClick={() => setMenuOpen(!menuOpen)}
						aria-label={menuOpen ? "Close navigation menu" : "Open navigation menu"}
						aria-expanded={menuOpen}
						aria-controls={menuOpen ? "mobile-navigation-menu" : undefined}
					>
						<span aria-hidden="true" className={`w-5 h-0.5 bg-stellar-dark transition-transform ${menuOpen ? "rotate-45 translate-y-2" : ""}`}></span>
						<span aria-hidden="true" className={`w-5 h-0.5 bg-stellar-dark transition-opacity ${menuOpen ? "opacity-0" : ""}`}></span>
						<span aria-hidden="true" className={`w-5 h-0.5 bg-stellar-dark transition-transform ${menuOpen ? "-rotate-45 -translate-y-2" : ""}`}></span>
					</button>
				</div>

				{/* Mobile Dropdown Menu */}
				{menuOpen && (
					<motion.div 
						id="mobile-navigation-menu"
						initial={{ opacity: 0, scale: 0.95 }}
						animate={{ opacity: 1, scale: 1 }}
						className="absolute top-full left-0 right-0 mt-4 mx-4 bg-white border border-gray-100 rounded-3xl shadow-2xl flex flex-col items-center space-y-4 py-8 text-gray-700 md:hidden z-50"
					>
						<Link href="/#howitworks" onClick={() => setMenuOpen(false)} className="text-lg font-bold">How It Works</Link>
						<Link href="/marketplace" onClick={() => setMenuOpen(false)} className="text-lg font-bold">Marketplace</Link>
						<Link href="https://edu-vault.gitbook.io/edu-vault-docs/" onClick={() => setMenuOpen(false)} className="text-lg font-bold">Docs</Link>

			</motion.nav>
		</header>
        <MobileDrawer isOpen={menuOpen} onClose={() => setMenuOpen(false)} address={isConnected ? address : null} networkName={networkName} balance={balance} onDisconnect={handleDisconnect} walletButton={<WalletButton />} />
		<NetworkMismatchBanner />
		</>
	);
}
