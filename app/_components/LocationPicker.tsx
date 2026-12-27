"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import { loadMaplibre } from "./maplibre";
import { useEffect, useId, useRef, useState } from "react";
import type { Map as MapLibreMap, Marker as MapLibreMarker } from "maplibre-gl";
import { SecondaryButton, TextField } from "@/ui";
import {
  DEFAULT_MAP_ZOOM,
  formatPointInWords,
  mapCentre,
  OPENFREEMAP_LIBERTY_STYLE,
  parseCoordinates,
} from "./locationHelpers";
import { PlaceSearch } from "./PlaceSearch";

export interface LocationPickerProps {
  label?: string;
  hint?: string;
  latText: string;
  lonText: string;
  onCoordsChange: (next: { latText: string; lonText: string }) => void;
  locationError?: string;
  latError?: string;
  lonError?: string;
  disabled?: boolean;
  required?: boolean;
}

export function LocationPicker({
  label = "Map location",
  hint = "Search, tap the map or use your location. Drag the pin to adjust it.",
  latText,
  lonText,
  onCoordsChange,
  locationError,
  latError,
  lonError,
  disabled = false,
  required = false,
}: LocationPickerProps) {
  const headingId = useId();
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markerRef = useRef<MapLibreMarker | null>(null);
  const maplibreRef = useRef<typeof import("maplibre-gl") | null>(null);
  const onCoordsChangeRef = useRef(onCoordsChange);
  const disabledRef = useRef(disabled);

  const [locating, setLocating] = useState(false);
  const [locationNotice, setLocationNotice] = useState<string | null>(null);
  const [tilesFailed, setTilesFailed] = useState(false);
  const [showManualFields, setShowManualFields] = useState(false);
  const [mapReady, setMapReady] = useState(false);

  useEffect(() => {
    onCoordsChangeRef.current = onCoordsChange;
  }, [onCoordsChange]);

  useEffect(() => {
    disabledRef.current = disabled;
  }, [disabled]);

  const parsed = parseCoordinates(latText, lonText);
  const chosenPoint = parsed.point;
  const chosenLat = chosenPoint?.lat ?? null;
  const chosenLon = chosenPoint?.lon ?? null;

  useEffect(() => {
    let cancelled = false;

    async function initMap() {
      const container = mapContainerRef.current;
      if (!container) return;

      try {
        const maplibregl = await loadMaplibre();
        if (cancelled || !mapContainerRef.current) return;
        maplibreRef.current = maplibregl;

        const initial = parseCoordinates(latText, lonText).point;
        // Referenced literally so Next can inline it into the client bundle at build time.
        const home = mapCentre(process.env.NEXT_PUBLIC_MAP_CENTER);
        const map = new maplibregl.Map({
          container: mapContainerRef.current,
          style: OPENFREEMAP_LIBERTY_STYLE,
          center: initial ? [initial.lon, initial.lat] : [home.lon, home.lat],
          zoom: initial ? 14 : DEFAULT_MAP_ZOOM,
          attributionControl: { compact: true },
        });
        mapRef.current = map;

        map.on("load", () => {
          if (!cancelled) {
            setMapReady(true);
          }
        });

        map.on("error", () => {
          if (!cancelled) {
            setTilesFailed(true);
          }
        });

        map.on("click", (event) => {
          if (cancelled || disabledRef.current) return;
          setLocationNotice(null);
          onCoordsChangeRef.current({
            latText: event.lngLat.lat.toFixed(5),
            lonText: event.lngLat.lng.toFixed(5),
          });
        });
      } catch {
        if (!cancelled) {
          setTilesFailed(true);
        }
      }
    }

    void initMap();

    return () => {
      cancelled = true;
      markerRef.current?.remove();
      markerRef.current = null;
      mapRef.current?.remove();
      mapRef.current = null;
    };
    // Initialize map once; chosenPoint updates are synced in the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const maplibregl = maplibreRef.current;
    if (!map || !maplibregl) return;

    if (chosenLat === null || chosenLon === null) {
      markerRef.current?.remove();
      markerRef.current = null;
      return;
    }

    if (!markerRef.current) {
      // A 44 px handle around the pin, so it can be dragged with a finger.
      const handle = document.createElement("div");
      handle.style.cssText = "width:44px;height:44px;display:flex;align-items:center;justify-content:center;cursor:grab";
      handle.setAttribute("aria-hidden", "true");
      const pinEl = document.createElement("div");
      pinEl.className = "pt-map-pin pt-map-pin-confirmed";
      pinEl.textContent = "1";
      handle.appendChild(pinEl);
      const marker = new maplibregl.Marker({ element: handle, draggable: !disabledRef.current })
        .setLngLat([chosenLon, chosenLat])
        .addTo(map);
      marker.on("dragend", () => {
        const { lat, lng } = marker.getLngLat();
        setLocationNotice(null);
        onCoordsChangeRef.current({ latText: lat.toFixed(5), lonText: lng.toFixed(5) });
      });
      markerRef.current = marker;
    } else {
      markerRef.current.setLngLat([chosenLon, chosenLat]);
    }

    if (map.getZoom() < 11) {
      map.easeTo({ center: [chosenLon, chosenLat], zoom: 14 });
    } else {
      map.panTo([chosenLon, chosenLat]);
    }
  }, [chosenLat, chosenLon, mapReady]);

  useEffect(() => {
    markerRef.current?.setDraggable(!disabled);
  }, [disabled]);

  function handleUseMyLocation() {
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      setLocationNotice("Browser location is unavailable. Tap the map or enter coordinates.");
      setShowManualFields(true);
      return;
    }

    setLocating(true);
    setLocationNotice(null);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        onCoordsChange({
          latText: position.coords.latitude.toFixed(5),
          lonText: position.coords.longitude.toFixed(5),
        });
        setLocationNotice("Location filled from your device.");
        setLocating(false);
      },
      () => {
        setLocationNotice("Location access was denied. Tap the map or enter coordinates.");
        setShowManualFields(true);
        setLocating(false);
      },
      { enableHighAccuracy: false, timeout: 10000 },
    );
  }

  function handleClearPin() {
    onCoordsChange({ latText: "", lonText: "" });
    setLocationNotice(null);
  }

  const hasFieldError = Boolean(latError) || Boolean(lonError);
  const showCoordinateFields = showManualFields || tilesFailed || hasFieldError;
  const canToggleManual = !tilesFailed && !hasFieldError;

  return (
    <div className="pt-field" role="group" aria-labelledby={headingId}>
      <span id={headingId} className="pt-field-label">
        {label}
        {required ? " (required)" : ""}
      </span>
      {hint ? <span className="pt-field-hint">{hint}</span> : null}

      <div className="pt-row">
        <SecondaryButton
          fullWidth
          disabled={disabled || locating}
          onClick={handleUseMyLocation}
        >
          {locating ? "Getting location..." : "Use my location"}
        </SecondaryButton>
      </div>

      <PlaceSearch
        disabled={disabled}
        near={() => {
          const centre = mapRef.current?.getCenter();
          return centre ? { lat: centre.lat, lon: centre.lng } : mapCentre(process.env.NEXT_PUBLIC_MAP_CENTER);
        }}
        onPick={(place) => {
          setLocationNotice(`Moved to ${place.name}. Drag the pin if it is not quite right.`);
          mapRef.current?.jumpTo({ center: [place.lon, place.lat], zoom: 15 });
          onCoordsChange({ latText: place.lat.toFixed(5), lonText: place.lon.toFixed(5) });
        }}
      />

      <div
        ref={mapContainerRef}
        role="region"
        aria-label="Location map. Tap to drop a pin. Drag it to adjust."
        style={{
          position: "relative",
          width: "100%",
          height: "220px",
          border: "var(--border-width) solid var(--ink)",
          backgroundColor: "var(--map-ground)",
          overflow: "hidden",
        }}
      />

      <div
        aria-live="polite"
        style={{
          border: "var(--border-width) solid var(--ink)",
          backgroundColor: chosenPoint ? "var(--flyer)" : "var(--field)",
          padding: "8px 10px",
        }}
      >
        <span className="pt-data" style={{ color: "var(--ink)" }}>
          {chosenPoint
            ? formatPointInWords(chosenPoint)
            : "No location chosen yet. Tap the map or use your location."}
        </span>
      </div>

      {locationNotice ? (
        <span className="pt-data" role="status">
          {locationNotice}
        </span>
      ) : null}

      {tilesFailed ? (
        <div role="status" className="pt-field-error">
          Map tiles could not load. Enter latitude and longitude below.
        </div>
      ) : null}

      <div className="pt-row">
        {canToggleManual ? (
          <SecondaryButton
            disabled={disabled}
            onClick={() => setShowManualFields((prev) => !prev)}
          >
            {showManualFields ? "Hide coordinates" : "Enter coordinates"}
          </SecondaryButton>
        ) : null}
        {latText || lonText ? (
          <SecondaryButton disabled={disabled} onClick={handleClearPin}>
            Clear location
          </SecondaryButton>
        ) : null}
      </div>

      {showCoordinateFields ? (
        <div className="pt-grid-2">
          <TextField
            label="Latitude"
            name="lat"
            type="number"
            step="any"
            min="-90"
            max="90"
            inputMode="decimal"
            disabled={disabled}
            value={latText}
            onChange={(event) =>
              onCoordsChange({
                latText: event.currentTarget.value,
                lonText,
              })
            }
            placeholder="Degrees north or south"
            error={latError}
          />
          <TextField
            label="Longitude"
            name="lon"
            type="number"
            step="any"
            min="-180"
            max="180"
            inputMode="decimal"
            disabled={disabled}
            value={lonText}
            onChange={(event) =>
              onCoordsChange({
                latText,
                lonText: event.currentTarget.value,
              })
            }
            placeholder="Degrees east or west"
            error={lonError}
          />
        </div>
      ) : null}

      {locationError ? (
        <span role="alert" className="pt-field-error">
          {locationError}
        </span>
      ) : null}
    </div>
  );
}
