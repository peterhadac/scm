// Map on MapLibre: mapcn (https://21st.dev/@mapcn, https://mapcn.dev, MIT),
// cut down to the parts we use. Ours: OpenFreeMap styles, the worker served
// from this site instead of a CDN, a message when the map can't start, and
// translated controls.
import type * as MapLibreGL from "maplibre-gl";
import type { MarkerOptions } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Minus, Plus } from "lucide-react";
import { cn } from "cn";
import { Spinner } from "@/components/ui/spinner";

type MapLibreModule = typeof MapLibreGL;

let maplibrePromise: Promise<MapLibreModule> | null = null;

function loadMapLibre() {
  maplibrePromise ??= Promise.all([
    import("maplibre-gl"),
    import("maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url"),
  ])
    .then(([lib, worker]) => {
      lib.setWorkerUrl(worker.default);
      return lib;
    })
    .catch((error) => {
      maplibrePromise = null;
      throw error;
    });
  return maplibrePromise;
}

// https://openfreemap.org: free, no key; attribution comes with the style.
const mapStyles = {
  light: "https://tiles.openfreemap.org/styles/positron",
  dark: "https://tiles.openfreemap.org/styles/dark",
};

type Theme = "light" | "dark";

// Check the document for an explicit theme (works with next-themes, etc.).
// Covers both `attribute="class"` (the default) and `attribute="data-theme"`.
function getDocumentTheme(): Theme | null {
  if (typeof document === "undefined") return null;
  const root = document.documentElement;
  if (root.classList.contains("dark")) return "dark";
  if (root.classList.contains("light")) return "light";
  const dataTheme = root.dataset.theme;
  if (dataTheme === "dark" || dataTheme === "light") return dataTheme;
  return null;
}

// Get system preference
function getSystemTheme(): Theme {
  if (typeof window === "undefined") return "light";
  return window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

function useResolvedTheme(): Theme {
  const [detectedTheme, setDetectedTheme] = useState<Theme>(
    () => getDocumentTheme() ?? getSystemTheme(),
  );

  useEffect(() => {
    // Watch for document theme changes (e.g., next-themes toggling the class
    // or the data-theme attribute).
    const observer = new MutationObserver(() => {
      setDetectedTheme(getDocumentTheme() ?? getSystemTheme());
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "data-theme"],
    });

    // Also watch for system preference changes
    const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
    const handleSystemChange = (e: MediaQueryListEvent) => {
      // Only use system preference if no document class is set
      if (!getDocumentTheme()) {
        setDetectedTheme(e.matches ? "dark" : "light");
      }
    };
    mediaQuery.addEventListener("change", handleSystemChange);

    return () => {
      observer.disconnect();
      mediaQuery.removeEventListener("change", handleSystemChange);
    };
  }, []);

  return detectedTheme;
}

type MapContextValue = {
  map: MapLibreGL.Map;
  mapLib: MapLibreModule;
  /** False while a style loads: add sources and layers only when true. */
  isLoaded: boolean;
};

const MapContext = createContext<MapContextValue | null>(null);

function useMap() {
  const context = useContext(MapContext);
  if (!context) {
    throw new Error("useMap must be used within a Map component");
  }
  return context;
}

type MapProps = {
  children?: ReactNode;
  className?: string;
  loadingLabel: string;
  /** Shown when the map can't start, e.g. without WebGL. */
  errorLabel: string;
} & Omit<MapLibreGL.MapOptions, "container" | "style">;

function Map({ children, className, loadingLabel, errorLabel, ...props }: MapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [instance, setInstance] = useState<Omit<MapContextValue, "isLoaded"> | null>(null);
  const [isLoaded, setIsLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const theme = useResolvedTheme();
  const currentTheme = useRef(theme);
  const initialProps = useRef(props);

  useEffect(() => {
    let cancelled = false;
    let map: MapLibreGL.Map | undefined;

    loadMapLibre()
      .then((mapLib) => {
        if (cancelled || !containerRef.current) return;
        map = new mapLib.Map({
          container: containerRef.current,
          style: mapStyles[currentTheme.current],
          renderWorldCopies: false,
          attributionControl: { compact: true },
          ...initialProps.current,
        });
        // No painter means WebGL2 is unavailable.
        if (!map.painter) throw new mapLib.GPUInitializationError({}, null);
        map.on("style.load", () => setIsLoaded(true));
        setInstance({ map, mapLib });
      })
      .catch((error) => {
        if (cancelled) return;
        console.error(error);
        setFailed(true);
      });

    return () => {
      cancelled = true;
      map?.remove();
      setInstance(null);
      setIsLoaded(false);
    };
  }, []);

  useEffect(() => {
    if (!instance || currentTheme.current === theme) return;
    currentTheme.current = theme;
    setIsLoaded(false);
    // A full reload, so that style.load always fires.
    instance.map.setStyle(mapStyles[theme], { diff: false });
  }, [instance, theme]);

  const value = useMemo(() => instance && { ...instance, isLoaded }, [instance, isLoaded]);

  return (
    <div className={cn("relative", className)}>
      <div ref={containerRef} className="size-full" />
      {!isLoaded && (
        <div
          role="status"
          className="pointer-events-none absolute inset-0 flex items-center justify-center gap-2 text-sm text-muted-foreground"
        >
          {failed ? errorLabel : <><Spinner />{loadingLabel}</>}
        </div>
      )}
      {value && <MapContext.Provider value={value}>{children}</MapContext.Provider>}
    </div>
  );
}

type MapMarkerProps = {
  longitude: number;
  latitude: number;
  children: ReactNode;
} & Pick<MarkerOptions, "offset">;

/** Puts its children on the map at a coordinate. */
function MapMarker({ longitude, latitude, offset, children }: MapMarkerProps) {
  const { map, mapLib } = useMap();
  const marker = useMemo(
    () => new mapLib.Marker({ element: document.createElement("div"), offset }).setLngLat([longitude, latitude]),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  useEffect(() => {
    marker.addTo(map);
    // MapLibre labels the wrapper "Map marker"; the children name themselves.
    for (const name of ["aria-label", "role", "tabindex"]) marker.getElement().removeAttribute(name);
    return () => {
      marker.remove();
    };
  }, [map, marker]);

  useEffect(() => {
    marker.setLngLat([longitude, latitude]).setOffset(offset ?? [0, 0]);
  }, [marker, longitude, latitude, offset]);

  return createPortal(children, marker.getElement());
}

function MapControls({ zoomInLabel, zoomOutLabel }: { zoomInLabel: string; zoomOutLabel: string }) {
  const { map } = useMap();
  const button =
    "t-hover flex size-10 cursor-pointer items-center justify-center hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset";
  return (
    <div className="absolute top-4 left-4 z-10 flex flex-col divide-y overflow-hidden rounded-md border bg-background">
      <button type="button" aria-label={zoomInLabel} className={button} onClick={() => map.zoomIn()}>
        <Plus className="size-4" />
      </button>
      <button type="button" aria-label={zoomOutLabel} className={button} onClick={() => map.zoomOut()}>
        <Minus className="size-4" />
      </button>
    </div>
  );
}

export { Map, useMap, MapMarker, MapControls };
