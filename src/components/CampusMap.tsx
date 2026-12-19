import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import type { LiveLocation, PickupPoint, Restaurant } from '../types/api';

interface CampusMapProps {
  center: [number, number];
  pickupPoints: PickupPoint[];
  restaurants?: Restaurant[];
  selectedPickupId?: number | null;
  onSelectPickup?: (id: number) => void;
  liveLocation?: LiveLocation | null;
  heightClass?: string;
}

export const CampusMap: React.FC<CampusMapProps> = ({
  center,
  pickupPoints,
  restaurants = [],
  selectedPickupId,
  onSelectPickup,
  liveLocation,
  heightClass = 'h-96',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center,
      zoom: 15,
      scrollWheelZoom: false,
    });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);
    markersLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      markersLayerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const layer = markersLayerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();

    pickupPoints.forEach((p) => {
      const selected = p.id === selectedPickupId;
      const circle = L.circleMarker([p.latitude, p.longitude], {
        radius: selected ? 10 : 7,
        color: selected ? '#0A624C' : '#0D7A5F',
        fillColor: selected ? '#0D7A5F' : '#10B981',
        fillOpacity: 0.9,
        weight: selected ? 3 : 2,
      });
      circle.bindPopup(
        `<strong>${escapeHtml(p.name)}</strong><br/><span>${escapeHtml(p.zone)}</span><br/><small>${escapeHtml(p.instructions)}</small>`,
      );
      if (onSelectPickup) {
        circle.on('click', () => onSelectPickup(p.id));
      }
      circle.addTo(layer);
    });

    restaurants.forEach((r) => {
      const marker = L.circleMarker([r.latitude, r.longitude], {
        radius: 6,
        color: '#0F172A',
        fillColor: '#334155',
        fillOpacity: 0.85,
        weight: 2,
      });
      marker.bindPopup(`<strong>${escapeHtml(r.name)}</strong><br/><span>${escapeHtml(r.locationText)}</span>`);
      marker.addTo(layer);
    });

    if (liveLocation) {
      const partnerMarker = L.circleMarker([liveLocation.latitude, liveLocation.longitude], {
        radius: 9,
        color: '#991B1B',
        fillColor: '#DC2626',
        fillOpacity: 0.95,
        weight: 3,
      });
      partnerMarker.bindPopup(
        `<strong>Delivery partner (Live GPS)</strong><br/><span>Accuracy: ±${Math.round(liveLocation.accuracyMeters ?? 0)}m</span>`,
      );
      partnerMarker.addTo(layer);
      map.panTo([liveLocation.latitude, liveLocation.longitude], { animate: true });
    } else if (pickupPoints.length > 0) {
      const target = pickupPoints.find((p) => p.id === selectedPickupId) ?? pickupPoints[0];
      map.panTo([target.latitude, target.longitude], { animate: false });
    } else {
      map.setView(center, 15);
    }
  }, [center, pickupPoints, restaurants, selectedPickupId, liveLocation, onSelectPickup]);

  return (
    <div className={`relative w-full ${heightClass} rounded-xl overflow-hidden border border-slate-200 bg-slate-100`}>
      <div ref={containerRef} className="w-full h-full" />
      <div className="pointer-events-none absolute top-3 left-3 z-[400] bg-white/95 border border-slate-200 rounded-lg px-3 py-1.5 text-xs text-slate-700 flex items-center gap-3">
        <span>Emerald: Verified CampusPods</span>
        <span aria-hidden="true">·</span>
        <span>Slate: Kitchens</span>
        {liveLocation && (
          <>
            <span aria-hidden="true">·</span>
            <span className="text-red-700 font-medium">Red: Live GPS</span>
          </>
        )}
      </div>
    </div>
  );
};

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
