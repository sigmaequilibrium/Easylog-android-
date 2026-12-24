import { X } from "lucide-react";

// Asks before saved data is replaced, converted or deleted. Only a choice changes something.
export const ConfirmDialog = ({ title, lines, choices, onClose }) => (
  <div className="fixed inset-0 bg-black/60 z-[80] flex items-center justify-center p-4 backdrop-blur-sm animate-fade-in">
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-title"
      className="bg-white rounded-2xl shadow-2xl w-full max-w-sm max-h-full overflow-y-auto"
    >
      <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between">
        <h2 id="confirm-title" className="font-bold text-gray-900">
          {title}
        </h2>
        <button
          type="button"
          onClick={onClose}
          className="text-gray-400 hover:text-gray-600"
          aria-label="Close"
        >
          <X size={20} />
        </button>
      </div>
      <div className="p-6">
        <div className="mb-6 space-y-2 text-sm text-gray-600 leading-relaxed">
          {lines.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
        <div className="space-y-3">
          {choices.map(({ label, isDanger, run }, i) => (
            <button
              key={label}
              type="button"
              onClick={() => {
                onClose();
                run();
              }}
              className={`w-full py-3 px-4 rounded-xl transition ${isDanger ? "bg-red-600 hover:bg-red-700 text-white font-bold" : i === 0 ? "bg-indigo-600 hover:bg-indigo-700 text-white font-bold" : "bg-white border border-gray-200 text-gray-700 hover:bg-gray-50 font-semibold"}`}
            >
              {label}
            </button>
          ))}
          <button
            type="button"
            onClick={onClose}
            className="w-full py-3 px-4 bg-white border border-gray-200 text-gray-600 hover:bg-gray-50 font-semibold rounded-xl transition"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  </div>
);
