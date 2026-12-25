import { useEffect, useState } from "react";
import {
  Briefcase,
  CircleAlert,
  CircleCheck,
  CircleQuestionMark,
  House,
  Info,
  MapPin,
  Navigation,
  Search,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { reverseGeocode, searchAddresses } from "../services/geocoding";
import { distanceInMeters, loadHomeWorkConfig, saveHomeWorkConfig } from "../services/homeWork";
import { getCurrentPosition } from "../services/location";

export const HomeWorkSettings = ({ onSaved, showNotification }) => {
  const [s, setS] = useState(loadHomeWorkConfig());
  const [a, setA] = useState(s.home.address || "");
  const [u, setU] = useState(s.work.address || "");
  const [m, setM] = useState([]);
  const [b, setB] = useState([]);
  const [g, setG] = useState(false);
  const [z, setZ] = useState(false);
  const [G, setG_1] = useState(false);
  const [_, set_] = useState(false);
  const [T, setT] = useState(null);
  useEffect(() => {
    if (typeof navigator !== "undefined" && "geolocation" in navigator) {
      navigator.geolocation.getCurrentPosition(
        (k) => {
          setT({
            lat: k.coords.latitude,
            lon: k.coords.longitude,
          });
        },
        () => {},
        {
          enableHighAccuracy: false,
          timeout: 5000,
          maximumAge: 60000,
        },
      );
    }
  }, []);
  const R = async () => {
    if (!a.trim()) {
      return;
    }
    setG(true);
    const k = await searchAddresses(a);
    setM(k);
    setG(false);
    if (k.length === 0) {
      if (showNotification != null) {
        showNotification(
          "No matching addresses found. Try adding street number or suburb.",
          "error",
        );
      }
    }
  };
  const W = async () => {
    if (!u.trim()) {
      return;
    }
    setZ(true);
    const k = await searchAddresses(u);
    setB(k);
    setZ(false);
    if (k.length === 0) {
      if (showNotification != null) {
        showNotification(
          "No matching addresses found. Try adding street number or suburb.",
          "error",
        );
      }
    }
  };
  const Z = (k) => {
    const C = {
      ...s.home,
      name: "Home",
      address: k.displayName || k.fullAddress,
      latitude: k.lat,
      longitude: k.lon,
    };
    const I = {
      ...s,
      home: C,
    };
    setS(I);
    setA(k.displayName || k.fullAddress);
    setM([]);
    saveHomeWorkConfig(I);
    showNotification?.("🏠 Home location updated & geocoded!", "success");
    onSaved?.(I);
  };
  const H = (k) => {
    const C = {
      ...s.work,
      name: s.work.name || "Office / Work",
      address: k.displayName || k.fullAddress,
      latitude: k.lat,
      longitude: k.lon,
    };
    const I = {
      ...s,
      work: C,
    };
    setS(I);
    setU(k.displayName || k.fullAddress);
    setB([]);
    saveHomeWorkConfig(I);
    showNotification?.("🏢 Work / Office location updated & geocoded!", "success");
    onSaved?.(I);
  };
  const U = async () => {
    setG_1(true);
    try {
      const k = await getCurrentPosition(true, { useInternetAddress: false });
      const C = k.coords.latitude;
      const I = k.coords.longitude;
      const fe = (await reverseGeocode(C, I)) || `${C.toFixed(5)}°, ${I.toFixed(5)}°`;
      const se = {
        ...s.home,
        name: "Home",
        address: fe,
        latitude: C,
        longitude: I,
      };
      const oe = {
        ...s,
        home: se,
      };
      setS(oe);
      setA(fe);
      setM([]);
      saveHomeWorkConfig(oe);
      showNotification?.("🏠 Home set to your current GPS position!", "success");
      onSaved?.(oe);
    } catch {
      showNotification?.(
        "Could not get current GPS coordinates. Please check location permissions.",
        "error",
      );
    } finally {
      setG_1(false);
    }
  };
  const q = async () => {
    set_(true);
    try {
      const k = await getCurrentPosition(true, { useInternetAddress: false });
      const C = k.coords.latitude;
      const I = k.coords.longitude;
      const fe = (await reverseGeocode(C, I)) || `${C.toFixed(5)}°, ${I.toFixed(5)}°`;
      const se = {
        ...s.work,
        name: s.work.name || "Office / Work",
        address: fe,
        latitude: C,
        longitude: I,
      };
      const oe = {
        ...s,
        work: se,
      };
      setS(oe);
      setU(fe);
      setB([]);
      saveHomeWorkConfig(oe);
      showNotification?.("🏢 Work set to your current GPS position!", "success");
      onSaved?.(oe);
    } catch {
      showNotification?.(
        "Could not get current GPS coordinates. Please check location permissions.",
        "error",
      );
    } finally {
      set_(false);
    }
  };
  const S = () => {
    const k = {
      ...s.home,
      address: "",
      latitude: null,
      longitude: null,
    };
    const C = {
      ...s,
      home: k,
    };
    setS(C);
    setA("");
    setM([]);
    saveHomeWorkConfig(C);
    showNotification?.("Home location cleared", "success");
    onSaved?.(C);
  };
  const K = () => {
    const k = {
      ...s.work,
      address: "",
      latitude: null,
      longitude: null,
    };
    const C = {
      ...s,
      work: k,
    };
    setS(C);
    setU("");
    setB([]);
    saveHomeWorkConfig(C);
    showNotification?.("Work location cleared", "success");
    onSaved?.(C);
  };
  const ue = (k, radiusMeters) => {
    const I = {
      ...s,
      [k]: {
        ...s[k],
        radiusMeters,
      },
    };
    setS(I);
    saveHomeWorkConfig(I);
    onSaved?.(I);
  };
  const Le = (autoDetectHomeAsPersonal) => {
    const C = {
      ...s,
      autoDetectHomeAsPersonal,
    };
    setS(C);
    saveHomeWorkConfig(C);
    showNotification?.(
      autoDetectHomeAsPersonal
        ? "✅ Trips to/from Home will auto-classify as Personal (ATO rule)"
        : "Trips to/from Home will not auto-classify",
      "success",
    );
    onSaved?.(C);
  };
  const me = (autoDetectWorkAsBusiness) => {
    const C = {
      ...s,
      autoDetectWorkAsBusiness,
    };
    setS(C);
    saveHomeWorkConfig(C);
    onSaved?.(C);
  };
  const xe =
    T && s.home.latitude && s.home.longitude
      ? distanceInMeters(T.lat, T.lon, s.home.latitude, s.home.longitude)
      : null;
  const O =
    T && s.work.latitude && s.work.longitude
      ? distanceInMeters(T.lat, T.lon, s.work.latitude, s.work.longitude)
      : null;
  return (
    <div className="space-y-6 animate-fade-in text-gray-800">
      <div className="bg-gradient-to-br from-emerald-900 to-teal-950 text-white rounded-2xl p-4 shadow-md border border-emerald-800/40 space-y-2">
        <div className="flex items-center space-x-2">
          <div className="bg-emerald-500/20 p-2 rounded-xl text-emerald-300">
            <ShieldCheck size={20} />
          </div>
          <div>
            <h3 className="text-sm font-bold text-white">ATO Commute & Frequent Places</h3>
            <p className="text-[11px] text-emerald-200">
              Auto-classify trips to protect business percentage under Division 28
            </p>
          </div>
        </div>
        <p className="text-xs text-emerald-100/90 leading-relaxed bg-black/20 p-2.5 rounded-xl border border-white/5">
          <strong>ATO Rule:</strong> Normal daily travel between your home and a regular place of
          employment is considered <em>private commute</em> and cannot be claimed as tax-deductible
          travel. By setting your Home and Work geocodes, EasyLog will automatically flag Home trips
          as <strong>Personal</strong> so you never overclaim.
        </p>
      </div>
      <div className="bg-white border-2 border-emerald-200 rounded-2xl p-4 shadow-sm space-y-3">
        <div className="flex items-start justify-between">
          <div className="space-y-1 pr-4">
            <div className="flex items-center space-x-2">
              <span className="font-bold text-sm text-gray-900">
                Auto-Detect Home Trips as Personal
              </span>
              <span className="bg-emerald-100 text-emerald-800 text-[10px] font-bold px-2 py-0.5 rounded-full">
                Recommended
              </span>
            </div>
            <p className="text-xs text-gray-600 leading-normal">
              Trips starting from or arriving at Home will be automatically classified as{" "}
              <strong>Personal</strong> (ATO non-deductible commute). You can always override
              individual trips when carrying bulky tools or for itinerant work.
            </p>
          </div>
          <label className="relative inline-flex items-center cursor-pointer shrink-0 mt-1">
            <input
              type="checkbox"
              checked={s.autoDetectHomeAsPersonal}
              onChange={(k) => Le(k.target.checked)}
              className="sr-only peer"
            />
            <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-600" />
          </label>
        </div>
        <div className="pt-2 border-t border-gray-100 flex items-center justify-between">
          <div className="flex items-center space-x-2 text-xs text-gray-700">
            <span>Auto-detect trips to Work/Office as Business:</span>
          </div>
          <label className="relative inline-flex items-center cursor-pointer shrink-0">
            <input
              type="checkbox"
              checked={s.autoDetectWorkAsBusiness}
              onChange={(k) => me(k.target.checked)}
              className="sr-only peer"
            />
            <div className="w-9 h-5 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-indigo-600" />
          </label>
        </div>
      </div>
      <div className="bg-white border border-gray-200 rounded-2xl p-4 shadow-sm space-y-4">
        <div className="flex items-center justify-between border-b border-gray-100 pb-3">
          <div className="flex items-center space-x-2.5">
            <div className="p-2 bg-emerald-50 text-emerald-600 rounded-xl">
              <House size={18} />
            </div>
            <div>
              <h4 className="font-bold text-sm text-gray-900">Home Address & Coordinates</h4>
              <p className="text-[11px] text-gray-500">
                Your primary residence for commute detection
              </p>
            </div>
          </div>
          {s.home.latitude && s.home.longitude && (
            <span className="flex items-center text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200">
              <CircleCheck size={12} className="mr-1" />
              GPS Linked
            </span>
          )}
        </div>
        <div className="space-y-2">
          <label className="block text-xs font-semibold text-gray-700">Home Street Address</label>
          <div className="flex space-x-2">
            <div className="relative flex-1">
              <input
                type="text"
                value={a}
                onChange={(k) => setA(k.target.value)}
                onKeyDown={(k) => k.key === "Enter" && R()}
                placeholder="e.g. 14 King Street, Sydney NSW"
                className="w-full text-xs px-3 py-2.5 border border-gray-300 rounded-xl focus:ring-2 focus:ring-emerald-500 focus:outline-none text-gray-900 pr-8"
              />
              {a && (
                <button
                  type="button"
                  onClick={() => {
                    setA("");
                    setM([]);
                  }}
                  className="absolute right-2.5 top-2.5 text-gray-400 hover:text-gray-600"
                >
                  ×
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={R}
              disabled={g || !a.trim()}
              className="px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-semibold flex items-center space-x-1 shrink-0 transition disabled:opacity-50"
            >
              <Search size={14} />
              <span>{g ? "Searching..." : "Geocode"}</span>
            </button>
          </div>
          <div className="flex items-center justify-between pt-1">
            <button
              type="button"
              onClick={U}
              disabled={G}
              className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 flex items-center space-x-1 transition hover:underline"
            >
              <Navigation size={13} className={G ? "animate-spin" : ""} />
              <span>{G ? "Getting GPS fix..." : "Use My Current GPS Location"}</span>
            </button>
            {s.home.address && (
              <button
                type="button"
                onClick={S}
                className="text-xs text-red-500 hover:text-red-700 flex items-center space-x-1"
              >
                <Trash2 size={12} />
                <span>Clear</span>
              </button>
            )}
          </div>
          {m.length > 0 && (
            <div className="bg-white border border-gray-200 rounded-xl shadow-lg mt-2 overflow-hidden divide-y divide-gray-100 z-10">
              <div className="bg-gray-50 px-3 py-1.5 text-[10px] font-bold text-gray-500 uppercase tracking-wider">
                Select matching address:
              </div>
              {m.map((k, C) => (
                <button
                  key={C}
                  type="button"
                  onClick={() => Z(k)}
                  className="w-full text-left px-3 py-2 text-xs hover:bg-emerald-50 transition flex items-start space-x-2"
                >
                  <MapPin size={14} className="text-emerald-600 shrink-0 mt-0.5" />
                  <div className="overflow-hidden">
                    <div className="font-semibold text-gray-900 truncate">{k.displayName}</div>
                    <div className="text-[10px] text-gray-500 truncate">{k.fullAddress}</div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
        {s.home.latitude && s.home.longitude ? (
          <div className="bg-emerald-50/70 border border-emerald-200/80 rounded-xl p-3 space-y-2 text-xs">
            <div className="flex justify-between items-center text-emerald-900">
              <span className="font-mono text-[11px] font-semibold">
                Lat: {s.home.latitude.toFixed(5)} • Lon: {s.home.longitude.toFixed(5)}
              </span>
              {xe !== null && (
                <span
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${xe <= (s.home.radiusMeters || 250) ? "bg-emerald-600 text-white animate-pulse" : "bg-emerald-200/80 text-emerald-800"}`}
                >
                  {xe <= (s.home.radiusMeters || 250)
                    ? "Currently at Home"
                    : `${(xe / 1000).toFixed(1)} km away`}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-between pt-1 border-t border-emerald-200/60 text-xs">
              <span className="flex-1 text-gray-600 font-medium">Detection Geofence Radius:</span>
              <div className="flex flex-wrap items-center gap-1">
                {[150, 250, 400, 600].map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => ue("home", k)}
                    className={`px-2 py-0.5 rounded text-[11px] font-semibold transition ${(s.home.radiusMeters || 250) === k ? "bg-emerald-700 text-white shadow-xs" : "bg-white text-gray-700 hover:bg-emerald-100 border border-emerald-200"}`}
                  >
                    {k}m
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="bg-amber-50 border border-amber-200/80 rounded-xl p-3 text-xs text-amber-800 flex items-start space-x-2">
            <CircleAlert size={15} className="shrink-0 mt-0.5 text-amber-600" />
            <span>
              Home is not yet geocoded. Enter your address above and tap <strong>Geocode</strong>,
              or tap <strong>Use Current Location</strong> while at home.
            </span>
          </div>
        )}
      </div>
      <div className="bg-white border border-gray-200 rounded-2xl p-4 shadow-sm space-y-4">
        <div className="flex items-center justify-between border-b border-gray-100 pb-3">
          <div className="flex items-center space-x-2.5">
            <div className="p-2 bg-indigo-50 text-indigo-600 rounded-xl">
              <Briefcase size={18} />
            </div>
            <div>
              <h4 className="font-bold text-sm text-gray-900">Workplace / Office</h4>
              <p className="text-[11px] text-gray-500">Office, depot, or primary work location</p>
            </div>
          </div>
          {s.work.latitude && s.work.longitude && (
            <span className="flex items-center text-[11px] font-semibold text-indigo-700 bg-indigo-50 px-2.5 py-1 rounded-full border border-indigo-200">
              <CircleCheck size={12} className="mr-1" />
              GPS Linked
            </span>
          )}
        </div>
        <div className="space-y-1">
          <label className="block text-xs font-semibold text-gray-700">Location Name / Label</label>
          <input
            type="text"
            value={s.work.name || ""}
            onChange={(k) => {
              const C = {
                ...s,
                work: {
                  ...s.work,
                  name: k.target.value,
                },
              };
              setS(C);
              saveHomeWorkConfig(C);
            }}
            placeholder="e.g. Head Office, CBD Depot, Warehouse"
            className="w-full text-xs px-3 py-2 border border-gray-300 rounded-xl focus:ring-2 focus:ring-indigo-500 focus:outline-none text-gray-900"
          />
        </div>
        <div className="space-y-2">
          <label className="block text-xs font-semibold text-gray-700">
            Workplace Street Address
          </label>
          <div className="flex space-x-2">
            <div className="relative flex-1">
              <input
                type="text"
                value={u}
                onChange={(k) => setU(k.target.value)}
                onKeyDown={(k) => k.key === "Enter" && W()}
                placeholder="e.g. 100 Miller St, North Sydney NSW"
                className="w-full text-xs px-3 py-2.5 border border-gray-300 rounded-xl focus:ring-2 focus:ring-indigo-500 focus:outline-none text-gray-900 pr-8"
              />
              {u && (
                <button
                  type="button"
                  onClick={() => {
                    setU("");
                    setB([]);
                  }}
                  className="absolute right-2.5 top-2.5 text-gray-400 hover:text-gray-600"
                >
                  ×
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={W}
              disabled={z || !u.trim()}
              className="px-3 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-semibold flex items-center space-x-1 shrink-0 transition disabled:opacity-50"
            >
              <Search size={14} />
              <span>{z ? "Searching..." : "Geocode"}</span>
            </button>
          </div>
          <div className="flex items-center justify-between pt-1">
            <button
              type="button"
              onClick={q}
              disabled={_}
              className="text-xs font-semibold text-indigo-700 hover:text-indigo-800 flex items-center space-x-1 transition hover:underline"
            >
              <Navigation size={13} className={_ ? "animate-spin" : ""} />
              <span>{_ ? "Getting GPS fix..." : "Use My Current GPS Location"}</span>
            </button>
            {s.work.address && (
              <button
                type="button"
                onClick={K}
                className="text-xs text-red-500 hover:text-red-700 flex items-center space-x-1"
              >
                <Trash2 size={12} />
                <span>Clear</span>
              </button>
            )}
          </div>
          {b.length > 0 && (
            <div className="bg-white border border-gray-200 rounded-xl shadow-lg mt-2 overflow-hidden divide-y divide-gray-100 z-10">
              <div className="bg-gray-50 px-3 py-1.5 text-[10px] font-bold text-gray-500 uppercase tracking-wider">
                Select matching address:
              </div>
              {b.map((k, C) => (
                <button
                  key={C}
                  type="button"
                  onClick={() => H(k)}
                  className="w-full text-left px-3 py-2 text-xs hover:bg-indigo-50 transition flex items-start space-x-2"
                >
                  <MapPin size={14} className="text-indigo-600 shrink-0 mt-0.5" />
                  <div className="overflow-hidden">
                    <div className="font-semibold text-gray-900 truncate">{k.displayName}</div>
                    <div className="text-[10px] text-gray-500 truncate">{k.fullAddress}</div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
        {s.work.latitude && s.work.longitude ? (
          <div className="bg-indigo-50/70 border border-indigo-200/80 rounded-xl p-3 space-y-2 text-xs">
            <div className="flex justify-between items-center text-indigo-900">
              <span className="font-mono text-[11px] font-semibold">
                Lat: {s.work.latitude.toFixed(5)} • Lon: {s.work.longitude.toFixed(5)}
              </span>
              {O !== null && (
                <span
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${O <= (s.work.radiusMeters || 250) ? "bg-indigo-600 text-white animate-pulse" : "bg-indigo-200/80 text-indigo-800"}`}
                >
                  {O <= (s.work.radiusMeters || 250)
                    ? "Currently at Work"
                    : `${(O / 1000).toFixed(1)} km away`}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-between pt-1 border-t border-indigo-200/60 text-xs">
              <span className="flex-1 text-gray-600 font-medium">Detection Geofence Radius:</span>
              <div className="flex flex-wrap items-center gap-1">
                {[150, 250, 400, 600].map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => ue("work", k)}
                    className={`px-2 py-0.5 rounded text-[11px] font-semibold transition ${(s.work.radiusMeters || 250) === k ? "bg-indigo-700 text-white shadow-xs" : "bg-white text-gray-700 hover:bg-indigo-100 border border-indigo-200"}`}
                  >
                    {k}m
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="bg-gray-50 border border-gray-200 rounded-xl p-3 text-xs text-gray-600 flex items-start space-x-2">
            <Info size={15} className="shrink-0 mt-0.5 text-gray-500" />
            <span>
              Work location is optional. When configured, trips between work and client sites will
              auto-classify as Work.
            </span>
          </div>
        )}
      </div>
      <div className="p-3.5 bg-gray-50 border border-gray-200/90 rounded-2xl text-[11px] text-gray-600 space-y-1.5 leading-relaxed">
        <div className="flex items-center space-x-1.5 font-bold text-gray-800">
          <CircleQuestionMark size={13} className="text-indigo-600" />
          <span>ATO Commute Reference (ITAA 1997 Division 28 & MT 2027)</span>
        </div>
        <p>
          Travel from home to a normal work base is considered personal by default. Exceptions exist
          if you are required to transport bulky work tools with no secure storage at work, or
          perform truly itinerant work across variable job sites. You can change any individual trip
          classification during verification.
        </p>
      </div>
    </div>
  );
};
