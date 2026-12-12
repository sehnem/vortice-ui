// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ActionIcon,
  Text,
  Tooltip,
  useComputedColorScheme,
  useMantineColorScheme,
} from "@mantine/core";
import type { ReactNode } from "react";

type IconName =
  | "plus"
  | "folder"
  | "chart"
  | "arrow"
  | "sun"
  | "moon"
  | "layers"
  | "file"
  | "refresh"
  | "sensor"
  | "wind"
  | "pin"
  | "history"
  | "settings"
  | "search"
  | "calendar"
  | "info"
  | "x";
const paths: Record<IconName, string> = {
  info: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-10v6m0-9v.01",
  x: "M6 6l12 12M18 6 6 18",
  calendar: "M4 5h16v16H4zM8 3v4m8-4v4M4 10h16M8 14h2m4 0h2m-8 3h2",
  sensor: "M9 3h6v12H9zM12 15v6M6 21h12M9 7H5m10 0h4M9 11H5m10 0h4",
  wind: "M3 8h12a3 3 0 1 0-3-3M3 12h16a3 3 0 1 1-3 3M3 16h5a3 3 0 1 1-3 3",
  pin: "M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Zm-4 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
  history: "M3 4v5h5M4 9a9 9 0 1 1 0 7M12 7v5l3 2",
  settings: "M4 7h16M4 17h16M8 4v6m8 4v6",
  search: "M21 21l-5-5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z",
  plus: "M12 5v14M5 12h14",
  folder: "M3 7V5a1 1 0 0 1 1-1h5l2 3h9a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7Z",
  chart: "M4 4v16h16M7 14l4-6 4 4 5-7",
  arrow: "M5 12h14m-5-5 5 5-5 5",
  sun: "M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z",
  moon: "M20.5 13A9 9 0 0 1 11 3.5a9 9 0 1 0 9.5 9.5Z",
  layers: "m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5",
  file: "M14 3H5v18h14V8l-5-5Zm0 0v6h5M8 13h8M8 17h5",
  refresh: "M20 7v5h-5M4 17v-5h5M6 6a8 8 0 0 1 13 3M5 15a8 8 0 0 0 13 3",
};

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  );
}

/** An information mark that explains the setting beside it, on hover or keyboard focus. */
export function Hint({ children, label }: { children: ReactNode; label: string }) {
  return (
    <Tooltip
      label={children}
      multiline
      w={320}
      withArrow
      openDelay={120}
      events={{ hover: true, focus: true, touch: true }}
    >
      <button type="button" className="hint" aria-label={`About ${label}`}>
        <Icon name="info" size={15} />
      </button>
    </Tooltip>
  );
}

/** A field with its explanation in a tooltip at the end of its label row. */
export function Hinted({
  hint,
  label,
  children,
}: {
  hint?: ReactNode;
  label: string;
  children: ReactNode;
}) {
  if (!hint) return <>{children}</>;
  return (
    <div className="hinted">
      {children}
      <Hint label={label}>{hint}</Hint>
    </div>
  );
}

export function Brand() {
  return (
    <Text className="brand-name" component="span">
      vortice<span>.</span>
    </Text>
  );
}

export function ThemeToggle() {
  const scheme = useComputedColorScheme("light");
  const { setColorScheme } = useMantineColorScheme();
  const label = scheme === "dark" ? "Use light appearance" : "Use dark appearance";
  return (
    <Tooltip label={label}>
      <ActionIcon
        aria-label={label}
        variant="default"
        size="lg"
        onClick={() => setColorScheme(scheme === "dark" ? "light" : "dark")}
      >
        <Icon name={scheme === "dark" ? "sun" : "moon"} />
      </ActionIcon>
    </Tooltip>
  );
}
