import React, { useState } from 'react';
import type {
  CalibrationConfig,
  ProjectileInfo,
  SpatialCoordinate,
  SpellEffect,
  TowerStatus,
  UnitInfo,
} from '../types';

interface Props {
  calibration: CalibrationConfig;
  selectedTarget: SpatialCoordinate | null;
  units?: UnitInfo[];
  projectiles?: ProjectileInfo[];
  spellEffects?: SpellEffect[];
  towersStatus?: TowerStatus;
  highlightMode?: 'all' | 'troop' | 'spell';
  onSelectLocation?: (locationKey: string) => void;
}

export const ArenaCanvas: React.FC<Props> = ({
  calibration,
  selectedTarget,
  units = [],
  projectiles = [],
  spellEffects = [],
  towersStatus,
  highlightMode = 'all',
  onSelectLocation,
}) => {
  const [showGridAndPaths, setShowGridAndPaths] = useState(true);
  const width = 420;
  const height = 580;
  const tileW = (width - 48) / 18;
  const tileH = (height - 48) / 32;

  const toPx = (nx: number, ny: number) => ({
    x: 24 + nx * (width - 48),
    y: 24 + ny * (height - 48),
  });

  const riverTop = toPx(0, 0.465).y;
  const riverBottom = toPx(0, 0.535).y;

  const leftUnlocked = Boolean(
    towersStatus?.enemy_left_broken || towersStatus?.enemy_king_broken
  );
  const rightUnlocked = Boolean(
    towersStatus?.enemy_right_broken || towersStatus?.enemy_king_broken
  );

  const towers = [
    {
      label: 'Enemy King',
      nx: 0.5,
      ny: 0.12,
      team: 'enemy',
      size: 18,
      broken: Boolean(towersStatus?.enemy_king_broken),
      hp: towersStatus?.enemy_king_hp ?? 4000,
    },
    {
      label: 'Enemy Left',
      nx: 0.25,
      ny: 0.24,
      team: 'enemy',
      size: 13,
      broken: Boolean(towersStatus?.enemy_left_broken),
      hp: towersStatus?.enemy_left_hp ?? 2500,
    },
    {
      label: 'Enemy Right',
      nx: 0.75,
      ny: 0.24,
      team: 'enemy',
      size: 13,
      broken: Boolean(towersStatus?.enemy_right_broken),
      hp: towersStatus?.enemy_right_hp ?? 2500,
    },
    {
      label: 'Friendly King',
      nx: 0.5,
      ny: 0.86,
      team: 'friendly',
      size: 18,
      broken: Boolean(towersStatus?.friendly_king_broken),
      hp: towersStatus?.friendly_king_hp ?? 4000,
    },
    {
      label: 'Friendly Left',
      nx: 0.25,
      ny: 0.76,
      team: 'friendly',
      size: 13,
      broken: Boolean(towersStatus?.friendly_left_broken),
      hp: towersStatus?.friendly_left_hp ?? 2500,
    },
    {
      label: 'Friendly Right',
      nx: 0.75,
      ny: 0.76,
      team: 'friendly',
      size: 13,
      broken: Boolean(towersStatus?.friendly_right_broken),
      hp: towersStatus?.friendly_right_hp ?? 2500,
    },
  ];

  return (
    <div className="relative flex flex-col items-center w-full">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full max-w-[400px] rounded-2xl border-2 border-slate-300 bg-[#e8f0e4] shadow-md"
        role="img"
        aria-label="ClashSense Spatial Arena Map"
      >
        <defs>
          <pattern
            id="lawnTiles"
            x={24}
            y={24}
            width={tileW * 2}
            height={tileH * 2}
            patternUnits="userSpaceOnUse"
          >
            <rect width={tileW * 2} height={tileH * 2} fill="#72be55" />
            <rect width={tileW} height={tileH} fill="#6ab44e" />
            <rect x={tileW} y={tileH} width={tileW} height={tileH} fill="#6ab44e" />
          </pattern>
          <pattern
            id="grid18x32"
            x={24}
            y={24}
            width={tileW}
            height={tileH}
            patternUnits="userSpaceOnUse"
          >
            <path
              d={`M ${tileW} 0 L 0 0 0 ${tileH}`}
              fill="none"
              stroke="rgba(255,255,255,0.22)"
              strokeWidth="0.7"
            />
          </pattern>
        </defs>

        {/* Outer stone border */}
        <rect
          x={14}
          y={14}
          width={width - 28}
          height={height - 28}
          rx={20}
          fill="#d6cfc2"
          stroke="#94a3b8"
          strokeWidth={2}
        />

        {/* Grass Arena Playfield */}
        <rect
          x={24}
          y={24}
          width={width - 48}
          height={height - 48}
          rx={14}
          fill="url(#lawnTiles)"
          stroke="#4b8b34"
          strokeWidth={2}
        />
        {showGridAndPaths && (
          <rect
            x={24}
            y={24}
            width={width - 48}
            height={height - 48}
            rx={14}
            fill="url(#grid18x32)"
          />
        )}

        {/* Territory overlay hints (left/right pockets unlock when enemy tower breaks) */}
        <rect
          x={24}
          y={24}
          width={(width - 48) / 2}
          height={riverTop - 24}
          fill={
            highlightMode === 'spell'
              ? 'rgba(147, 51, 234, 0.16)'
              : leftUnlocked
                ? 'rgba(16, 185, 129, 0.16)'
                : highlightMode === 'troop'
                  ? 'rgba(225, 29, 72, 0.16)'
                  : 'rgba(225, 29, 72, 0.05)'
          }
        />
        <rect
          x={width / 2}
          y={24}
          width={(width - 48) / 2}
          height={riverTop - 24}
          fill={
            highlightMode === 'spell'
              ? 'rgba(147, 51, 234, 0.16)'
              : rightUnlocked
                ? 'rgba(16, 185, 129, 0.16)'
                : highlightMode === 'troop'
                  ? 'rgba(225, 29, 72, 0.16)'
                  : 'rgba(225, 29, 72, 0.05)'
          }
        />
        <rect
          x={24}
          y={riverBottom}
          width={width - 48}
          height={height - 24 - riverBottom}
          fill={
            highlightMode === 'troop'
              ? 'rgba(37, 99, 235, 0.12)'
              : highlightMode === 'spell'
                ? 'rgba(147, 51, 234, 0.12)'
                : 'rgba(37, 99, 235, 0.04)'
          }
        />

        {/* Stone lane path center */}
        <line
          x1={width / 2}
          y1={24}
          x2={width / 2}
          y2={height - 24}
          stroke="rgba(255, 255, 255, 0.45)"
          strokeDasharray="6 6"
          strokeWidth={2}
        />

        {/* Sparkling River */}
        <rect
          x={24}
          y={riverTop}
          width={width - 48}
          height={riverBottom - riverTop}
          fill="#22b8cf"
          stroke="#0c8599"
          strokeWidth={1.5}
        />
        <text
          x={width / 2}
          y={(riverTop + riverBottom) / 2 + 4}
          textAnchor="middle"
          fill="#ffffff"
          fontSize="10"
          fontWeight="700"
          fontFamily="monospace"
        >
          RIVER
        </text>

        {/* Left & Right Wooden Bridges */}
        {[0.25, 0.75].map((bx, idx) => {
          const p = toPx(bx, 0.5);
          return (
            <g key={idx}>
              <rect
                x={p.x - 24}
                y={riverTop - 5}
                width={48}
                height={riverBottom - riverTop + 10}
                rx={6}
                fill="#c68b59"
                stroke="#7c4d2b"
                strokeWidth={2}
              />
              <line
                x1={p.x - 20}
                y1={riverTop + 5}
                x2={p.x + 20}
                y2={riverTop + 5}
                stroke="#8c5832"
                strokeWidth={1.5}
              />
              <line
                x1={p.x - 20}
                y1={riverBottom - 5}
                x2={p.x + 20}
                y2={riverBottom - 5}
                stroke="#8c5832"
                strokeWidth={1.5}
              />
            </g>
          );
        })}

        {/* Towers */}
        {towers.map((t) => {
          const p = toPx(t.nx, t.ny);
          const isEnemy = t.team === 'enemy';
          return (
            <g key={t.label}>
              <rect
                x={p.x - t.size}
                y={p.y - t.size}
                width={t.size * 2}
                height={t.size * 2}
                rx={7}
                fill={t.broken ? '#cbd5e1' : isEnemy ? '#f43f5e' : '#3b82f6'}
                stroke={t.broken ? '#64748b' : '#ffffff'}
                strokeDasharray={t.broken ? '4 2' : undefined}
                strokeWidth={2.5}
              />
              {!t.broken ? (
                <rect
                  x={p.x - 6}
                  y={p.y - 6}
                  width={12}
                  height={12}
                  rx={3}
                  fill={isEnemy ? '#ffe4e6' : '#dbeafe'}
                />
              ) : (
                <text
                  x={p.x}
                  y={p.y + 4}
                  textAnchor="middle"
                  fill="#475569"
                  fontSize="11"
                  fontWeight="800"
                >
                  ✕
                </text>
              )}
              <rect
                x={p.x - 38}
                y={p.y + t.size + 4}
                width={76}
                height={15}
                rx={4}
                fill="rgba(255, 255, 255, 0.92)"
              />
              <text
                x={p.x}
                y={p.y + t.size + 14}
                textAnchor="middle"
                fill={t.broken ? '#64748b' : '#0f172a'}
                fontSize="8"
                fontWeight="700"
              >
                {t.broken ? `${t.label} (Broken)` : `${t.label} (${t.hp})`}
              </text>
            </g>
          );
        })}

        {/* Clickable calibrated waypoint pins */}
        {Object.entries(calibration.locations).map(([key, loc]) => {
          const p = toPx(loc.norm_x, loc.norm_y);
          const isSelected = selectedTarget?.location_key === key;
          const shortTag = loc.label
            .replace('Near ', '')
            .replace('Friendly ', 'Our ')
            .replace('Enemy ', 'En ')
            .replace(' (Anti-Hog)', '')
            .replace(' Corner', '');
          return (
            <g
              key={key}
              className="cursor-pointer group"
              onClick={() => onSelectLocation?.(key)}
            >
              <title>{`Deploy at ${loc.label}`}</title>
              <circle
                cx={p.x}
                cy={p.y}
                r={isSelected ? 10 : 7}
                fill={isSelected ? '#2563eb' : 'rgba(255, 255, 255, 0.9)'}
                stroke={isSelected ? '#ffffff' : '#1e293b'}
                strokeWidth={isSelected ? 2.5 : 1.5}
              />
              <circle cx={p.x} cy={p.y} r={2.2} fill={isSelected ? '#ffffff' : '#2563eb'} />
              <text
                x={p.x}
                y={p.y - 9}
                textAnchor="middle"
                fill="#0f172a"
                fontSize="7"
                fontWeight="700"
                style={{
                  paintOrder: 'stroke',
                  stroke: 'rgba(255,255,255,0.9)',
                  strokeWidth: '2.5px',
                }}
              >
                {shortTag}
              </text>
            </g>
          );
        })}

        {/* Spell Splash Impact Rings */}
        {spellEffects.map((fx) => {
          const p = toPx(fx.x, fx.y);
          const color =
            fx.name === 'Zap'
              ? '#0284c7'
              : fx.name === 'The Log'
                ? '#b45309'
                : fx.name === 'Arrows'
                  ? '#7c3aed'
                  : '#ea580c';
          return (
            <g key={fx.id}>
              <circle
                cx={p.x}
                cy={p.y}
                r={42}
                fill={`${color}33`}
                stroke={color}
                strokeWidth={3}
                className="animate-ping"
              />
              <circle cx={p.x} cy={p.y} r={24} fill={`${color}44`} stroke={color} strokeWidth={2} />
            </g>
          );
        })}

        {/* A* Pathfinding Waypoint Lines */}
        {showGridAndPaths &&
          units.map((u) => {
            if (!u.waypoints || u.waypoints.length === 0) return null;
            const start = toPx(u.x, u.y);
            const pts = [
              `${start.x},${start.y}`,
              ...u.waypoints.map(([wx, wy]) => {
                const wp = toPx(wx, wy);
                return `${wp.x},${wp.y}`;
              }),
            ].join(' ');
            return (
              <polyline
                key={`path-${u.id}`}
                points={pts}
                fill="none"
                stroke={u.team === 'enemy' ? 'rgba(225,29,72,0.55)' : 'rgba(37,99,235,0.6)'}
                strokeWidth={2}
                strokeDasharray="4 3"
              />
            );
          })}

        {/* Flying Projectiles (Tower shots & ranged bolts) */}
        {projectiles.map((pr) => {
          const p = toPx(pr.x, pr.y);
          const color = pr.team === 'enemy' ? '#f43f5e' : '#2563eb';
          return (
            <g
              key={pr.id}
              style={{
                transform: `translate(${p.x}px, ${p.y}px)`,
                transition: 'transform 0.1s linear',
              }}
            >
              <circle cx={0} cy={0} r={4.5} fill={color} stroke="#ffffff" strokeWidth={1.5} />
            </g>
          );
        })}

        {/* Active Friendly & Enemy Units (smoothly interpolated at 60fps) */}
        {units.map((u) => {
          const p = toPx(u.x, u.y);
          const isEnemy = u.team === 'enemy';
          const fill = isEnemy ? '#e11d48' : '#2563eb';
          const hpRatio = Math.max(0, Math.min(1, (u.hp ?? 100) / (u.max_hp ?? 100)));
          return (
            <g
              key={u.id}
              style={{
                transform: `translate(${p.x}px, ${p.y}px)`,
                transition: 'transform 0.12s linear',
              }}
            >
              {u.is_flying && (
                <ellipse cx={0} cy={10} rx={9} ry={4} fill="rgba(15, 23, 42, 0.28)" />
              )}
              {(u.engaged || u.fsm_state === 'ATTACKING') && (
                <circle
                  cx={0}
                  cy={0}
                  r={17}
                  fill="rgba(245, 158, 11, 0.25)"
                  stroke="#f59e0b"
                  strokeWidth={2}
                  className="animate-ping"
                />
              )}
              {/* HP Bar */}
              <rect x={-16} y={-20} width={32} height={4.5} rx={2} fill="#e2e8f0" stroke="#94a3b8" strokeWidth={0.6} />
              <rect
                x={-16}
                y={-20}
                width={32 * hpRatio}
                height={4.5}
                rx={2}
                fill={isEnemy ? '#e11d48' : '#10b981'}
              />
              {/* Character Token */}
              <circle cx={0} cy={0} r={11.5} fill={fill} stroke="#ffffff" strokeWidth={2.5} />
              <text
                x={0}
                y={3.5}
                textAnchor="middle"
                fill="#ffffff"
                fontSize="8.5"
                fontWeight="800"
              >
                {u.name.slice(0, 2).toUpperCase()}
              </text>
              {/* Name Pill */}
              <rect
                x={-38}
                y={13}
                width={76}
                height={15}
                rx={5}
                fill="#ffffff"
                stroke={fill}
                strokeWidth={1.2}
              />
              <text
                x={0}
                y={23.5}
                textAnchor="middle"
                fill="#0f172a"
                fontSize="8.5"
                fontWeight="700"
              >
                {u.name}
              </text>
            </g>
          );
        })}

        {/* Selected target marker */}
        {selectedTarget && (
          <g>
            {(() => {
              const p = toPx(selectedTarget.norm_x, selectedTarget.norm_y);
              const color = selectedTarget.valid ? '#059669' : '#e11d48';
              return (
                <>
                  <circle
                    cx={p.x}
                    cy={p.y}
                    r={22}
                    fill={
                      selectedTarget.valid
                        ? 'rgba(16, 185, 129, 0.22)'
                        : 'rgba(225, 29, 72, 0.22)'
                    }
                    stroke={color}
                    strokeWidth={2.5}
                    strokeDasharray="4 3"
                  />
                  <circle cx={p.x} cy={p.y} r={7.5} fill={color} stroke="#fff" strokeWidth={2} />
                  <rect
                    x={Math.min(width - 148, Math.max(26, p.x - 64))}
                    y={Math.max(26, p.y - 38)}
                    width={128}
                    height={21}
                    rx={6}
                    fill="#ffffff"
                    stroke={color}
                    strokeWidth={1.5}
                  />
                  <text
                    x={Math.min(width - 84, Math.max(90, p.x))}
                    y={Math.max(40, p.y - 24)}
                    textAnchor="middle"
                    fill="#0f172a"
                    fontSize="10"
                    fontWeight="700"
                  >
                    {selectedTarget.label}
                  </text>
                </>
              );
            })()}
          </g>
        )}
      </svg>

      <div className="mt-2.5 flex flex-wrap items-center justify-center gap-3 text-xs font-medium text-slate-600">
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-blue-600" /> Friendly
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-rose-600" /> Enemy
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-purple-600" /> Spell Anywhere
        </span>
        <button
          type="button"
          onClick={() => setShowGridAndPaths((s) => !s)}
          className="rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-2 py-0.5 text-[11px] font-mono font-bold text-slate-700 cursor-pointer"
        >
          {showGridAndPaths ? 'Hide 18×32 Grid & A*' : 'Show 18×32 Grid & A*'}
        </button>
      </div>
    </div>
  );
};
