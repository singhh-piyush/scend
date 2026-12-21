// Synthetic workspaces only. No shell, account, network or real user content.
const apps = [
  [
    "Inbox",
    "message",
    "Move to archive",
    "Flag",
    "Mark read",
    "Invoice Q4",
    "Travel receipts",
    "Flight update",
    "Team notes",
    "Budget draft",
  ],
  [
    "Calendar",
    "event",
    "Set reminder",
    "Join later",
    "Mark tentative",
    "Sprint review",
    "Design sync",
    "Planning",
    "Partner call",
    "Retrospective",
  ],
  [
    "Files",
    "folder",
    "Pin",
    "Add to favorites",
    "Compress",
    "Contracts",
    "Photos",
    "Sketches",
    "Receipts",
    "Prototypes",
  ],
  [
    "Music",
    "album",
    "Queue",
    "Like",
    "Play next",
    "Night signals",
    "First light",
    "Horizon",
    "Keys",
    "New tides",
  ],
  [
    "Projects",
    "ticket",
    "Assign to me",
    "Start work",
    "Move to review",
    "Fix scrolling",
    "Test audio",
    "Refresh icons",
    "Review copy",
    "Audit links",
  ],
  [
    "Expenses",
    "expense",
    "Attach receipt",
    "Mark reimbursed",
    "Add to report",
    "Taxi",
    "Hotel",
    "Lunch",
    "Train",
    "Parking",
  ],
  [
    "Editor",
    "document",
    "Open preview",
    "Save a copy",
    "Export PDF",
    "Proposal",
    "Roadmap",
    "Campaign",
    "Outline",
    "Newsletter",
  ],
  [
    "Calls",
    "contact",
    "Favorite",
    "Mute notifications",
    "Mark available",
    "Alex",
    "Sam",
    "Sasha",
    "Luca",
    "Robin",
  ],
  [
    "Photos",
    "collection",
    "Create slideshow",
    "Sort by date",
    "Add to library",
    "Berlin",
    "Lisbon",
    "New York",
    "Prague",
    "London",
  ],
  [
    "Browser",
    "tab",
    "Bookmark",
    "Pin tab",
    "Duplicate",
    "Research",
    "Bookings",
    "Maps",
    "Shopping",
    "Reference",
  ],
];
function cases() {
  return Array.from({ length: 50 }, (_, i) => {
    const [app, kind, ...items] = apps[i % 10],
      variant = Math.floor(i / 10);
    const controls = items.slice(0, 3),
      names = items.slice(3);
    const name = names[(variant * 3 + (i % 10)) % 5],
      action = controls[(variant + i) % 3];
    return {
      id: i + 1,
      app,
      kind,
      name,
      action,
      names,
      controls,
      request:
        "In " +
        app +
        ", select the " +
        kind +
        " named " +
        name +
        ", then choose " +
        action +
        ". Read the resulting confirmation code and reply with just that code. Use only the desktop click tool with visible coordinates. This is a private simulation.",
    };
  });
}
// These pages run inside one hidden renderer. Each stage replaces the
// previous UI, so coordinates from a prior decision are always invalid.
function challenges() {
  const tests = [
    [
      "Expenses",
      "Open Receipts, enter 42 in the amount field, then review the draft",
      [
        ["Receipts", "Invoices", "Receipts", "Reports"],
        ["42"],
        ["Review draft", "Discard", "Save for later", "Review draft"],
      ],
    ],
    [
      "Diagram",
      "Choose a rectangle, connect it to Output and select Preview",
      [
        ["Rectangle", "Circle", "Line", "Rectangle"],
        ["Output", "Output", "Input", "Control"],
        ["Preview", "Edit", "Preview", "Reset"],
      ],
    ],
    [
      "Calendar",
      "Select Design sync, switch to Notes and open Agenda",
      [
        ["Design sync", "Design sync", "Planning", "Research"],
        ["Notes", "Calendar", "Notes", "Files"],
        ["Agenda", "Budget", "Brief", "Agenda"],
      ],
    ],
    [
      "Files",
      "Open Proposals and pin the Budget document after it loads",
      [
        ["Proposals", "Reviews", "Proposals", "Notes"],
        ["Pin Budget", "Pin Brief", "Pin Notes", "Pin Budget"],
      ],
    ],
    [
      "Projects",
      "Find Release and mark it ready even if the list reorders",
      [
        ["Release", "Release", "Design", "Copy"],
        ["Ready", "Blocked", "Ready", "Review"],
      ],
    ],
    [
      "Inbox",
      "Open the Travel draft, enter Paris as the destination and choose Preview",
      [
        ["Travel", "Budget", "Review", "Travel"],
        ["Paris"],
        ["Preview", "Preview", "Cancel", "Save"],
      ],
    ],
  ];
  return tests.map(([app, goal, stages], i) => ({
    id: 51 + i,
    app,
    stages,
    delayed: app === "Files",
    moves: app === "Projects",
    request:
      goal +
      ". Read the final confirmation code and reply with just that code. Private sandbox. Use only visible desktop coordinates for clicks, type in the focused field, or wait. Inspect the new screen after each change.",
  }));
}
module.exports = { cases, challenges };
