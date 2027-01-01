export interface TranslationDict {
  staffNotice: string;
  allergens: {
    gluten: string;
    milk: string;
    eggs: string;
    fish: string;
    crustaceans: string;
    molluscs: string;
    tree_nuts: string;
    peanuts: string;
    soy: string;
    celery: string;
    mustard: string;
    sesame: string;
    sulphites: string;
    lupin: string;
  };
  dietary: {
    vegetarian: string;
    vegan: string;
    gluten_free: string;
  };
  allergenStatus: {
    contains: string;
    unverified: string;
    no_declared_match: string;
  };
  ui: {
    welcomeTitle: string;
    scanAgain: string;
    /** One-line allergen notice for the scan page; the full notice stays in the order sheet. */
    noticeShort: string;
    selectLanguage: string;
    selectDietary: string;
    selectAllergens: string;
    continueToMenu: string;
    menuTitle: string;
    cartTitle: string;
    addToCart: string;
    /** Accessible name of a dish's + button. */
    addDish: string;
    connectingOrder: string;
    quantity: string;
    notes: string;
    notesPlaceholder: string;
    total: string;
    checkout: string;
    decrease: string;
    increase: string;
    emptyCart: string;
    itemAdded: string;
    placeOrder: string;
    placingOrder: string;
    orderSuccess: string;
    orderId: string;
    orderStatus: string;
    statusPlaced: string;
    statusBumped: string;
    statusCancelled: string;
    reconnecting: string;
    unavailable: string;
    allergenWarningTitle: string;
    allergenWarningDescription: string;
    allergenAckCheckbox: string;
    chatTitle: string;
    chatPlaceholder: string;
    chatSend: string;
    chatNotice: string;
    chatClose: string;
    chatEmpty: string;
    chatThinking: string;
    chatUnavailable: string;
    chatOffline: string;
    waiterMic: string;
    waiterListening: string;
    waiterSpeechNote: string;
    waiterMicBlocked: string;
    waiterNotHeard: string;
    waiterVoiceUnavailable: string;
    waiterNoVoice: string;
    waiterSpeakOn: string;
    waiterStopSpeaking: string;
    waiterSeeDish: string;
    waiterTopPick: string;
    waiterSwitchLanguage: string;
    loadingMenu: string;
    menuError: string;
    retry: string;
    table: string;
    placedAt: string;
    items: string;
    orderMore: string;
  };
  /** The one question before the menu, and the line that shows and changes its answer. */
  allergy: {
    question: string;
    no: string;
    yes: string;
    notListed: string;
    /** Contains {list}. */
    avoiding: string;
    none: string;
    change: string;
    save: string;
    failed: string;
  };
  /** What the cart costs, before ordering. Rates are filled in as {rate}. */
  cart: {
    food: string;
    service: string;
    serviceNote: string;
    tax: string;
    cash: string;
    digital: string;
  };
  menu: {
    taxNote: string;
    pricesIncludeVat: string;
    from: string;
    serviceNotice: string;
    /** Heading of the featured-dish photo strip. */
    favourites: string;
    /** The way back to this phone's latest order, and the same while its bill is to pay. */
    yourOrder: string;
    yourOrderPay: string;
    /** After the food total on the menu's order button, where prices leave sales tax out. */
    plusTax: string;
  };
  dish: {
    /** Contains {n}. */
    /** By menu_item.spice_level 0..3. */
    spice: [string, string, string, string];
    serves: string;
    /** Contains {n}; used when n is exactly 1 (Urdu's singular "فرد"). */
    servesOne: string;
    /** Contains {total}. */
    addToOrder: string;
    /** Contains {group}. */
    chooseGroup: string;
    chooseOne: string;
    /** Contains {n}. */
    choose: string;
    /** Contains {n}. */
    upTo: string;
    optional: string;
    soldOut: string;
    size: string;
    notVegan: string;
    ingredients: string;
    notVegetarian: string;
    leaveOutNotice: string;
    /** A left-out choice on a cart line. Contains {label}. */
    leaveOut: string;
    /** Contains {names}. */
    choiceGone: string;
    changed: string;
    quantity: string;
  };
  bill: {
    /** Contains {billNo}. */
    paid: string;
    /** Contains {count}: pay-it-forward chai on the settled bill. */
    payForward: string;
  };
  pay: {
    button: string;
    subtotal: string;
    total: string;
    vatIncluded: string;
    service: string;
    choose: string;
    /** Contains {rate}. */
    taxRate: string;
    methods: Record<"cash" | "card" | "wallet" | "raast" | "bank_transfer", string>;
    labels: Record<"raast_id" | "jazzcash" | "easypaisa" | "iban" | "account_title", string>;
    /** Contains {name} and {qty}. */
    removed: string;
    /** Contains {total}. */
    cash: string;
    card: string;
    sent: string;
    /** Contains {total}. */
    payTo: string;
    sampleBanner: string;
    copy: string;
    copied: string;
    copyFailed: string;
    reference: string;
    invalidReference: string;
    paid: string;
    sending: string;
    networkError: string;
    noBill: string;
    /** Contains {total}, {rate} and {method}. */
    paidAmount: string;
    /** Contains {total}, {rate} and {method}: a settled bill whose prices included VAT. */
    paidVatIncluded: string;
    /** Contains {button}: the "I've paid" label, after the service changed on a transfer claim. */
    serviceChanged: string;
    cancelled: string;
    visitEnded: string;
  };
  counter: {
    /** Menu header on a counter QR. */
    header: string;
    /** Pay sheet title and the prompt under the pickup number. */
    payPrompt: string;
    pickupNumber: string;
    preparing: string;
    /** Contains {label}. */
    ready: string;
    collected: string;
    cancelled: string;
    /** Contains {total}. */
    cash: string;
    card: string;
  };
  call: {
    button: string;
    help: string;
    water: string;
    /** Used when the venue has no service_extra_label. */
    extra: string;
    called: string;
    resolved: string;
    /** Contains {seconds}. */
    wait: string;
    already: string;
    failed: string;
  };
  /** Ordering at a table: waiting for a waiter, the 4-digit number, and what happens after sending. */
  order: {
    waiting: string;
    thanks: string;
    numberTitle: string;
    numberHelp: string;
    /** Contains {n}. */
    numberDigit: string;
    numberWrong: string;
    tooManyTries: string;
    /** Contains {seconds}. */
    tryAgainIn: string;
    askWaiter: string;
    tooFast: string;
    tooBig: string;
    bigFirst: string;
    confirming: string;
    declined: string;
    unavailable: string;
    /** Contains {names}. */
    soldOut: string;
    /** The owner changed a price since the dish went in the cart. */
    pricesChanged: string;
    failed: string;
  };
  /** After paying: stars, thumbs per dish and a comment, private to the venue. */
  review: {
    title: string;
    /** Contains {n}. */
    star: string;
    dishes: string;
    /** Contains {dish}. */
    liked: string;
    /** Contains {dish}. */
    disliked: string;
    comment: string;
    private: string;
    send: string;
    sending: string;
    thanks: string;
    failed: string;
    google: string;
  };
}
