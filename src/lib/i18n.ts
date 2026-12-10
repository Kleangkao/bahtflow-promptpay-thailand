export type Locale = "en" | "th";

export const BAHTFLOW_LOCALE_KEY = "bahtflow_locale_v1";

export function getInitialLocale(): Locale {
  if (typeof window === "undefined") return "en";
  try {
    const saved = window.localStorage.getItem(BAHTFLOW_LOCALE_KEY);
    if (saved === "th" || saved === "en") return saved;
    const nav = window.navigator?.language?.toLowerCase() ?? "";
    if (nav.startsWith("th")) return "th";
  } catch {
    // ignore storage errors
  }
  return "en";
}

export function formatThb(amount: number): string {
  return `฿${amount.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatUsd(amount: number): string {
  return `$${amount.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatShortTime(date: Date, locale: Locale): string {
  const timeStr = date.toLocaleTimeString(locale === "th" ? "th-TH" : "en-US", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: locale !== "th",
  });
  return locale === "th" ? `วันนี้, ${timeStr}` : `Today, ${timeStr}`;
}

export const UI_COPY = {
  en: {
    // Nav & Tabs
    navHome: "Home",
    navAssets: "Assets",
    navScanPay: "Scan & Pay",
    navActivity: "Activity",
    navAccount: "Account",
    // Mode
    modeLive: "Live",
    modeDemo: "Demo",
    demoLabel: "Demo wallet · Simulated",
    // Verification
    verified: "Verified",
    verifyId: "Verify ID",
    // Hero Card
    spendableBalance: "Spendable balance",
    noWalletConnected: "No wallet connected",
    connectWalletToPay: "Connect a wallet to pay",
    addWallet: "Add wallet",
    readyToPayPromptPay: "Ready to pay PromptPay",
    viewPortfolio: "View portfolio",
    // Home quick actions & sections
    addFunds: "Add funds",
    convert: "Convert",
    recentActivity: "Recent Activity",
    viewAll: "View All",
    noPaymentsYet: "No payments yet",
    scanPromptPayDesc: "Scan any Thai PromptPay QR to pay with crypto.",
    connectWalletFirstDesc: "Create a wallet with email or connect Phantom/Solflare to start paying.",
    scanAPromptPayQr: "Scan a PromptPay QR",
    // Scan
    scanPromptPayQr: "Scan PromptPay QR",
    stopCamera: "Stop camera",
    useCamera: "Use camera",
    pastePromptPayQr: "Paste PromptPay QR",
    continueBtn: "Continue",
    uploadQrImage: "Upload QR image",
    trySampleQr: "Try sample Thai PromptPay QR (Demo)",
    cameraTip: "Allow camera access in your browser settings, or upload/paste a QR below.",
    // Amount
    paying: "Paying",
    exactQuoteNext: "Exact USDC quote shown on next step",
    enterAnAmount: "Enter an amount",
    minAmountHint: "Minimum payment",
    maxAmountHint: "Max per payment",
    // Review & Confirm
    reviewConfirm: "Review & Confirm",
    payingViaPromptPay: "Paying via PromptPay",
    personalPromptPayNote: "Personal PromptPay ID · confirmed on settlement",
    recipientGets: "Recipient gets",
    totalYouAuthorize: "Total you authorize",
    updating: "Updating…",
    funding: "Funding",
    quoting: "quoting…",
    viewBreakdown: "View payment breakdown",
    hideBreakdown: "Hide payment breakdown",
    exchangeRate: "Exchange rate",
    convertedAmount: "Converted amount",
    providerFxFee: "Provider & FX fee",
    autoConvertShortfall: "Auto-convert shortfall",
    gasMethod: "Gas method",
    confirmationsEta: "Confirmations & ETA",
    expectedRemaining: "Expected remaining",
    fundingRoute: "Funding route",
    paymentsUnavailable: "Payments Unavailable",
    instantPromptPaySettlement: "Instant PromptPay settlement",
    // Processing
    sendingPayment: "Sending payment…",
    settlingPromptPay: "Settling PromptPay payment…",
    pleaseWait: "Please keep this screen open.",
    // Receipt
    paidPromptPayInstant: "Paid · PromptPay Instant",
    simulatedReceiptBadge: "Simulated Preview · Not a Real Payment",
    topupCompleted: "Top-up completed",
    convertCompleted: "Conversion completed",
    txDetails: "Transaction details",
    hideTxDetails: "Hide transaction details",
    reference: "Reference",
    time: "Time",
    totalCharged: "Total charged",
    providerFee: "Provider fee",
    networkGas: "Network gas",
    onChainTx: "On-chain tx",
    viewExplorer: "View on Solscan",
    done: "Done",
    shareReceipt: "Share receipt",
    receiptCopied: "Receipt copied",
    payAgain: "Pay again",
    // Activity
    searchPlaceholder: "Search merchant, amount, or ref",
    filterAll: "All",
    filterPayments: "Payments",
    filterConverts: "Converts",
    filterTopups: "Top-ups",
    noMatchingActivity: "No matching activity",
    // Account
    connectedWallets: "Connected wallets",
    addBtn: "+ Add",
    active: "Active",
    switchBtn: "Switch",
    disconnectBtn: "Remove",
    paymentPreferences: "Payment preferences",
    autoConvert: "Auto-convert",
    autoConvertDesc: "Use SOL when USDC is low",
    identityVerification: "Identity verification",
    language: "Language",
    // Add Funds / Receive
    receiveCrypto: "Receive crypto",
    copyAddress: "Copy address",
    copied: "Copied",
    networkWarning: "Send only supported assets on the selected network.",
    // Convert
    solToUsdc: "SOL to USDC",
    estFeeSlippage: "Estimated fee & slippage",
    autoConvertActiveNote: "Auto-Convert is active — it converts only the exact shortfall when you pay a PromptPay QR.",
    autoConvertOffNote: "Auto-Convert is off — turn it on in Account to convert automatically at checkout.",
    convertQuoteExpiresIn: "Quote refreshes in",
    // Assets
    yourAssets: "Your assets",
    spendableBalanceLabel: "Spendable balance",
    portfolioValueLabel: "Portfolio value",
    allNetworks: "All networks",
    searchAssets: "Search assets",
    loadingPrices: "Loading live prices…",
    dataByCoinGecko: "Data by CoinGecko",
  },
  th: {
    // Nav & Tabs
    navHome: "หน้าหลัก",
    navAssets: "สินทรัพย์",
    navScanPay: "สแกนจ่าย",
    navActivity: "ประวัติ",
    navAccount: "บัญชี",
    // Mode
    modeLive: "ใช้งานจริง",
    modeDemo: "ทดลอง",
    demoLabel: "กระเป๋าทดลอง · จำลอง",
    // Verification
    verified: "ยืนยันแล้ว",
    verifyId: "ยืนยันตัวตน",
    // Hero Card
    spendableBalance: "ยอดพร้อมใช้",
    noWalletConnected: "ยังไม่ได้เชื่อมต่อกระเป๋า",
    connectWalletToPay: "เชื่อมต่อกระเป๋าเพื่อเริ่มจ่าย",
    addWallet: "เพิ่มกระเป๋า",
    readyToPayPromptPay: "พร้อมจ่าย PromptPay",
    viewPortfolio: "ดูพอร์ตสินทรัพย์",
    // Home quick actions & sections
    addFunds: "เพิ่มเงิน",
    convert: "แลกเปลี่ยน",
    recentActivity: "รายการล่าสุด",
    viewAll: "ดูทั้งหมด",
    noPaymentsYet: "ยังไม่มีรายการ",
    scanPromptPayDesc: "สแกน QR พร้อมเพย์ไทยเพื่อจ่ายด้วยคริปโต",
    connectWalletFirstDesc: "สร้างกระเป๋าด้วยอีเมล หรือเชื่อม Phantom / Solflare เพื่อเริ่มใช้งาน",
    scanAPromptPayQr: "สแกน QR พร้อมเพย์",
    // Scan
    scanPromptPayQr: "สแกน QR พร้อมเพย์",
    stopCamera: "ปิดกล้อง",
    useCamera: "เปิดกล้องสแกน",
    pastePromptPayQr: "วางรหัส QR พร้อมเพย์",
    continueBtn: "ถัดไป",
    uploadQrImage: "อัปโหลดรูปภาพ QR",
    trySampleQr: "ลองสแกน QR พร้อมเพย์ตัวอย่าง (ทดลอง)",
    cameraTip: "อนุญาตการใช้กล้องในการตั้งค่าเบราว์เซอร์ หรืออัปโหลด/วาง QR ด้านล่าง",
    // Amount
    paying: "จ่ายให้",
    exactQuoteNext: "ระบบจะแสดงเรต USDC จริงในขั้นตอนถัดไป",
    enterAnAmount: "ระบุจำนวนเงิน",
    minAmountHint: "ขั้นต่ำ",
    maxAmountHint: "สูงสุดต่อรายการ",
    // Review & Confirm
    reviewConfirm: "ตรวจสอบและยืนยัน",
    payingViaPromptPay: "จ่ายผ่านพร้อมเพย์",
    personalPromptPayNote: "บัญชีพร้อมเพย์บุคคล · ยืนยันชื่อผู้รับเมื่อโอนสำเร็จ",
    recipientGets: "ผู้รับจะได้รับ",
    totalYouAuthorize: "ยอดสุทธิที่อนุมัติ",
    updating: "กำลังอัปเดต…",
    funding: "แหล่งเงิน",
    quoting: "กำลังเช็กเรต…",
    viewBreakdown: "ดูรายละเอียดค่าธรรมเนียม",
    hideBreakdown: "ซ่อนรายละเอียด",
    exchangeRate: "อัตราแลกเปลี่ยน",
    convertedAmount: "จำนวนเงินที่แปลง",
    providerFxFee: "ค่าบริการและอัตราแลกเปลี่ยน",
    autoConvertShortfall: "แลกส่วนต่างอัตโนมัติ",
    gasMethod: "วิธีจ่ายค่าแก๊ส",
    confirmationsEta: "การยืนยันและเวลา",
    expectedRemaining: "ยอดคงเหลือโดยประมาณ",
    fundingRoute: "เส้นทางการจ่าย",
    paymentsUnavailable: "ยังไม่เปิดให้บริการจ่ายเงินชั่วคราว",
    instantPromptPaySettlement: "โอนเงินพร้อมเพย์ทันที",
    // Processing
    sendingPayment: "กำลังส่งรายการ…",
    settlingPromptPay: "กำลังโอนเงินเข้าพร้อมเพย์…",
    pleaseWait: "กรุณาเปิดหน้าจอนี้ค้างไว้สักครู่",
    // Receipt
    paidPromptPayInstant: "จ่ายแล้ว · พร้อมเพย์ทันที",
    simulatedReceiptBadge: "ใบเสร็จจำลอง · ไม่ใช่การโอนเงินจริง",
    topupCompleted: "เติมเงินสำเร็จ",
    convertCompleted: "แลกเปลี่ยนสำเร็จ",
    txDetails: "รายละเอียดรายการ",
    hideTxDetails: "ซ่อนรายละเอียด",
    reference: "รหัสอ้างอิง",
    time: "เวลา",
    totalCharged: "ยอดรวมที่จ่าย",
    providerFee: "ค่าบริการ",
    networkGas: "ค่าแก๊สเครือข่าย",
    onChainTx: "ธุรกรรมบนเชน",
    viewExplorer: "ดูบน Solscan",
    done: "เสร็จสิ้น",
    shareReceipt: "แชร์ใบเสร็จ",
    receiptCopied: "คัดลอกใบเสร็จแล้ว",
    payAgain: "จ่ายอีกครั้ง",
    // Activity
    searchPlaceholder: "ค้นหาชื่อร้าน ยอดเงิน หรือรหัสอ้างอิง",
    filterAll: "ทั้งหมด",
    filterPayments: "จ่ายเงิน",
    filterConverts: "แลกเปลี่ยน",
    filterTopups: "เติมเงิน",
    noMatchingActivity: "ไม่พบรายการที่ค้นหา",
    // Account
    connectedWallets: "กระเป๋าที่เชื่อมต่อ",
    addBtn: "+ เพิ่ม",
    active: "ใช้งานอยู่",
    switchBtn: "สลับ",
    disconnectBtn: "นำออก",
    paymentPreferences: "การตั้งค่าการจ่ายเงิน",
    autoConvert: "แลกเปลี่ยนอัตโนมัติ",
    autoConvertDesc: "ใช้ SOL เมื่อ USDC ไม่พอ",
    identityVerification: "ยืนยันตัวตน",
    language: "ภาษา",
    // Add Funds / Receive
    receiveCrypto: "รับคริปโต",
    copyAddress: "คัดลอกที่อยู่กระเป๋า",
    copied: "คัดลอกแล้ว",
    networkWarning: "โอนเฉพาะเหรียญที่รองรับบนเครือข่ายที่เลือกเท่านั้น",
    // Convert
    solToUsdc: "SOL เป็น USDC",
    estFeeSlippage: "ค่าธรรมเนียมและความคลาดเคลื่อนโดยประมาณ",
    autoConvertActiveNote: "เปิดใช้งานแลกอัตโนมัติแล้ว — ระบบจะแลกเฉพาะส่วนต่างที่ขาดเมื่อจ่าย QR พร้อมเพย์",
    autoConvertOffNote: "ปิดการแลกอัตโนมัติอยู่ — เปิดได้ที่หน้าบัญชีเพื่อให้ระบบแลกอัตโนมัติตอนจ่ายเงิน",
    convertQuoteExpiresIn: "อัปเดตเรตใน",
    // Assets
    yourAssets: "สินทรัพย์ของคุณ",
    spendableBalanceLabel: "ยอดพร้อมใช้",
    portfolioValueLabel: "มูลค่าพอร์ตรวม",
    allNetworks: "ทุกเครือข่าย",
    searchAssets: "ค้นหาสินทรัพย์",
    loadingPrices: "กำลังโหลดราคาล่าสุด…",
    dataByCoinGecko: "ข้อมูลราคาจาก CoinGecko",
  },
} as const;

export type UiCopy = (typeof UI_COPY)[Locale];
