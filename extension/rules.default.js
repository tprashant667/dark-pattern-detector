// fallback rules, used when the backend is not reachable and nothing is cached
const DEFAULT_RULES = {
  version: 1,
  rules: [
    {
      id: "fake_urgency",
      category: "fake_urgency",
      weight: 0.6,
      reason: "Uses urgency words or a countdown to rush the decision",
      patterns: [
        "\\bhurry\\b",
        "offer ends",
        "ends soon",
        "limited time",
        "last chance",
        "\\b\\d{1,2}:\\d{2}(:\\d{2})?\\b"
      ],
      exclude: []
    },
    {
      id: "scarcity",
      category: "scarcity",
      weight: 0.65,
      reason: "Claims low stock or high demand to create pressure",
      patterns: [
        "only \\d+ left",
        "\\d+ (people|others|users) (are )?(viewing|watching|looking at)",
        "low stock",
        "almost (gone|sold out)",
        "selling fast",
        "in high demand"
      ],
      exclude: []
    },
    {
      id: "confirmshaming",
      category: "confirmshaming",
      weight: 0.65,
      reason: "Opt-out option is worded to make the user feel guilty",
      clickableOnly: true,
      patterns: [
        "no thanks,? i",
        "i don[’']?t (like|want|need)",
        "i[’']?ll pass",
        "i prefer (paying|to pay) full price",
        "i[’']?m not interested in (saving|deals|discounts)"
      ],
      exclude: []
    },
    {
      id: "hidden_costs",
      category: "hidden_costs",
      weight: 0.7,
      reason: "Extra fee shown only at checkout, not with the product price",
      needsAmount: true,
      patterns: [
        "(convenience|platform|handling|service|processing|booking) (fee|charge)",
        "additional charges?"
      ],
      exclude: []
    },
    {
      id: "forced_action",
      category: "forced_action",
      weight: 0.65,
      reason: "Forces the user to register before they can see or do something basic",
      patterns: [
        "sign ?up to (see|view|continue|unlock|get)",
        "create an account to",
        "(log ?in|register) to (see|view|continue)",
        "account required"
      ],
      exclude: []
    }
  ]
};
