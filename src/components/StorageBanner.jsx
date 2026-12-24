import { HardDrive } from "lucide-react";

const MESSAGES = {
  low: {
    title: "The storage is almost full",
    text: "Export a backup soon. Then delete old trips or use Archive & Reset.",
  },
  photos: {
    title: "The storage is full: new photos are not saved",
    text: "The readings are saved. Export a backup, then use Archive & Reset to make room.",
  },
  full: {
    title: "The storage is full: your last change is not saved",
    text: "Keep the app open. Export a backup, then use Archive & Reset to make room.",
  },
};

// Stays on screen until there is room again.
export const StorageBanner = ({ saving, onOpenBackup }) => {
  const message = MESSAGES[saving];
  if (!message) {
    return null;
  }
  return (
    <div
      role="alert"
      className={`rounded-2xl p-3.5 shadow-md text-white flex items-center justify-between gap-3 ${saving === "low" ? "bg-amber-600" : "bg-red-600"}`}
    >
      <div className="flex items-start space-x-3">
        <HardDrive size={20} className="shrink-0 mt-0.5" />
        <div>
          <div className="text-sm font-bold leading-tight">{message.title}</div>
          <p className="text-xs leading-snug mt-1">{message.text}</p>
        </div>
      </div>
      <button
        type="button"
        onClick={onOpenBackup}
        className="px-3 py-2 bg-white text-gray-900 text-xs font-bold rounded-xl shrink-0"
      >
        Open Backup
      </button>
    </div>
  );
};
