import React, { type ReactNode } from "react";
import {
  View,
  Text,
  Pressable,
  TextInput,
  StyleSheet,
  Platform,
  type ViewStyle,
  type TextStyle,
} from "react-native";
import Svg, {
  Path,
  Circle,
  Rect,
  Defs,
  LinearGradient,
  Stop,
  Ellipse,
  G,
} from "react-native-svg";
import type { Category, Device } from "./domain";
export const C = {
  bg: "#F6F8FA",
  white: "#FFFFFF",
  ink: "#202B3B",
  muted: "#7A8493",
  line: "#E9EDF2",
  blue: "#3973EE",
  softBlue: "#EDF3FF",
  green: "#27886D",
  amber: "#BE791C",
};
export const font =
  Platform.OS === "web"
    ? 'Pretendard, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    : "Pretendard";
export function Txt({
  children,
  size = 16,
  color = C.ink,
  weight = "400",
  style,
  ...rest
}: {
  children?: ReactNode;
  size?: number;
  color?: string;
  weight?: TextStyle["fontWeight"];
  style?: TextStyle;
} & Omit<React.ComponentProps<typeof Text>, "style">) {
  return (
    <Text
      {...rest}
      style={[
        {
          fontFamily: font,
          fontSize: size,
          lineHeight: size * 1.55,
          color,
          fontWeight: weight,
        },
        style,
      ]}
    >
      {children}
    </Text>
  );
}
const paths: Record<string, string> = {
  home: "M3 11 12 3l9 8v9a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z",
  devices: "M7 3h10v18H7z M10 18h4 M4 6v12 M20 6v12",
  shield: "M12 3 20 6v6c0 5-8 9-8 9s-8-4-8-9V6z M8 12l3 3 5-6",
  receipt: "M6 3h12v18l-3-2-3 2-3-2-3 2z M9 8h6 M9 12h6 M9 16h3",
  compare: "M8 3v18 M4 7l4-4 4 4 M16 21V3 M12 17l4 4 4-4",
  support:
    "M4 12a8 8 0 0 1 16 0 M4 12v5h4v-6H4 M20 12v5h-4v-6h4 M20 17c0 4-4 4-8 4",
  settings:
    "M9 4h6l1 3 3 1 1 4-2 3 0 3-4 2-3-2-3 0-2-4 2-3 0-3z M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6",
  bell: "M6 9a6 6 0 0 1 12 0v6l2 3H4l2-3z M10 21h4",
  search: "M10.5 3a7.5 7.5 0 1 0 0 15 7.5 7.5 0 0 0 0-15 M16 16l5 5",
  plus: "M12 5v14 M5 12h14",
  right: "m9 5 7 7-7 7",
  arrow: "M5 12h14 M13 6l6 6-6 6",
  close: "m6 6 12 12 M18 6 6 18",
  check: "m5 12 4 4L19 6",
  upload: "M12 16V3 M7 8l5-5 5 5 M4 15v6h16v-6",
  download: "M12 3v13 M7 11l5 5 5-5 M4 17v4h16v-4",
  clock: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18 M12 7v5l3 2",
  calendar: "M4 5h16v16H4z M4 10h16 M8 3v4 M16 3v4",
  folder: "M3 6h7l2 3h9v12H3z",
  external: "M14 3h7v7 M21 3 11 13 M11 5H3v16h16v-8",
  info: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18 M12 11v6 M12 7v1",
  trash: "M3 6h18 M6 6l1 15h10l1-15 M9 6V3h6v3 M10 10v7 M14 10v7",
  camera: "M3 7h4l2-3h6l2 3h4v14H3z M12 10a4 4 0 1 0 0 8 4 4 0 0 0 0-8",
  laptop: "M5 4h14v13H5z M2 20l3-3h14l3 3z",
  phone: "M7 2h10v20H7z M10 18h4",
  audio: "M4 14v-3a8 8 0 0 1 16 0v3 M4 12h4v8H4z M16 12h4v8h-4z",
  globe:
    "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18 M3 12h18 M12 3c-5 5-5 13 0 18 M12 3c5 5 5 13 0 18",
  spark: "m12 3 3 6 6 3-6 3-3 6-3-6-6-3 6-3z",
  image: "M3 3h18v18H3z M3 17l5-5 4 4 3-3 6 6 M8 7h1",
  edit: "m15 4 5 5 M4 16 16 4l4 4L8 20H4z",
  logout: "M9 4H4v16h5 M9 12h12 M16 7l5 5-5 5",
};
export function Icon({
  name,
  size = 20,
  color = C.muted,
}: {
  name: string;
  size?: number;
  color?: string;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d={paths[name] ?? paths.devices}
        stroke={color}
        strokeWidth={1.65}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}
export function Logo({ small = false }: { small?: boolean }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
      <View
        style={{
          width: small ? 32 : 36,
          height: small ? 32 : 36,
          backgroundColor: C.blue,
          borderRadius: 11,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Icon name="shield" size={23} color="white" />
      </View>
      <Txt size={small ? 18 : 22} weight="800" style={{ letterSpacing: -0.9 }}>
        carefolio
        <Txt size={14} color={C.blue} weight="800">
          .
        </Txt>
      </Txt>
    </View>
  );
}
export function Button({
  children,
  onPress,
  icon,
  variant = "primary",
  disabled = false,
  small = false,
  style,
}: {
  children: ReactNode;
  onPress: () => void;
  icon?: string;
  variant?: "primary" | "secondary" | "ghost" | "danger";
  disabled?: boolean;
  small?: boolean;
  style?: ViewStyle;
}) {
  const fg =
    variant === "primary"
      ? "white"
      : variant === "danger"
        ? "#D24C54"
        : variant === "ghost"
          ? C.blue
          : C.ink;
  return (
    <Pressable
      accessibilityRole="button"
      aria-disabled={disabled}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        {
          minHeight: small ? 36 : 44,
          paddingHorizontal: small ? 13 : 18,
          paddingVertical: 9,
          borderRadius: 11,
          flexDirection: "row",
          justifyContent: "center",
          alignItems: "center",
          gap: 7,
          backgroundColor:
            variant === "primary"
              ? C.blue
              : variant === "secondary"
                ? C.white
                : variant === "danger"
                  ? "#FFF0F1"
                  : "transparent",
          borderWidth: variant === "secondary" ? 1 : 0,
          borderColor: C.line,
          opacity: disabled ? 0.45 : pressed ? 0.72 : 1,
        },
        style,
      ]}
    >
      {icon ? <Icon name={icon} color={fg} size={17} /> : null}
      <Txt color={fg} weight="600" size={small ? 15 : 16}>
        {children}
      </Txt>
    </Pressable>
  );
}
export function Card({
  children,
  style,
}: {
  children: ReactNode;
  style?: ViewStyle;
}) {
  return (
    <View
      style={[
        {
          backgroundColor: C.white,
          borderWidth: 1,
          borderColor: C.line,
          borderRadius: 18,
          padding: 24,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}
export function Badge({
  children,
  tone = "blue",
}: {
  children: ReactNode;
  tone?: "blue" | "green" | "amber" | "gray";
}) {
  const colors = {
    blue: [C.blue, C.softBlue],
    green: [C.green, "#EDF7F2"],
    amber: [C.amber, "#FFF6E7"],
    gray: [C.muted, "#F0F2F5"],
  }[tone];
  return (
    <View
      style={{
        alignSelf: "flex-start",
        paddingHorizontal: 9,
        paddingVertical: 4,
        borderRadius: 6,
        backgroundColor: colors[1],
      }}
    >
      <Txt size={14} color={colors[0]} weight="600">
        {children}
      </Txt>
    </View>
  );
}
export function Field({
  label,
  value,
  onChange,
  placeholder = "",
  multiline = false,
  number = false,
  hint,
  required = false,
  autoFocus = false,
  inputRef,
}: {
  label: string;
  value: string;
  onChange: (s: string) => void;
  placeholder?: string;
  multiline?: boolean;
  number?: boolean;
  hint?: string;
  required?: boolean;
  autoFocus?: boolean;
  inputRef?: React.Ref<TextInput>;
}) {
  return (
    <View style={{ gap: 7, flex: 1, minWidth: 140 }}>
      <Txt size={15} weight="600">
        {label}
        {required ? <Txt color={C.blue}> *</Txt> : null}
      </Txt>
      <TextInput
        ref={inputRef}
        accessibilityLabel={label}
        aria-required={required}
        autoFocus={autoFocus}
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor="#A5ADB8"
        multiline={multiline}
        keyboardType={number ? "numeric" : "default"}
        style={{
          fontFamily: font,
          fontSize: 16,
          color: C.ink,
          borderWidth: 1,
          borderColor: "#DDE3EB",
          borderRadius: 10,
          paddingHorizontal: 13,
          paddingVertical: 12,
          backgroundColor: C.white,
          minHeight: multiline ? 130 : 44,
          textAlignVertical: "top",
        }}
      />
      {hint ? (
        <Txt size={14} color={C.muted}>
          {hint}
        </Txt>
      ) : null}
    </View>
  );
}
export function Choices<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <View style={{ gap: 8 }}>
      <Txt size={15} weight="600">
        {label}
      </Txt>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
        {options.map((o) => (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: value === o.value }}
            aria-pressed={value === o.value}
            key={o.value}
            onPress={() => onChange(o.value)}
            style={{
              paddingVertical: 9,
              paddingHorizontal: 12,
              borderRadius: 9,
              backgroundColor: value === o.value ? C.softBlue : C.white,
              borderWidth: 1,
              borderColor: value === o.value ? "#BACFFC" : C.line,
            }}
          >
            <Txt
              size={15}
              color={value === o.value ? C.blue : C.muted}
              weight={value === o.value ? "600" : "400"}
            >
              {o.label}
            </Txt>
          </Pressable>
        ))}
      </View>
    </View>
  );
}
export function Empty({
  title,
  body,
  action,
}: {
  title: string;
  body: string;
  action?: ReactNode;
}) {
  return (
    <View style={{ padding: 45, alignItems: "center", gap: 12 }}>
      <View
        style={{ padding: 20, borderRadius: 24, backgroundColor: C.softBlue }}
      >
        <Icon name="folder" size={34} color={C.blue} />
      </View>
      <Txt weight="700" size={20}>
        {title}
      </Txt>
      <Txt color={C.muted} style={{ textAlign: "center" }}>
        {body}
      </Txt>
      {action}
    </View>
  );
}
export function ProductArt({
  category,
  brand = "Apple",
  width = 180,
  height = 140,
}: {
  category: Category;
  brand?: string;
  width?: number;
  height?: number;
}) {
  const blue = brand === "Samsung";
  return (
    <Svg width={width} height={height} viewBox="0 0 240 180">
      <Defs>
        <LinearGradient id="metal" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#E8EBED" />
          <Stop offset="0.45" stopColor="#B8BFC6" />
          <Stop offset="1" stopColor="#DDE2E5" />
        </LinearGradient>
        <LinearGradient id="screen" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor={blue ? "#B5D9F1" : "#CDD9CF"} />
          <Stop offset="0.5" stopColor={blue ? "#608AC8" : "#8CA2A1"} />
          <Stop offset="1" stopColor={blue ? "#152E67" : "#354649"} />
        </LinearGradient>
        <LinearGradient id="phone" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#D5D7D9" />
          <Stop offset="1" stopColor="#92999E" />
        </LinearGradient>
      </Defs>
      <Ellipse
        cx="124"
        cy="164"
        rx={category === "laptop" ? 89 : 60}
        ry="6"
        fill="#D4DAE0"
        opacity="0.4"
      />
      {category === "phone" ? (
        <G>
          <G transform="rotate(-9 100 90)">
            <Rect
              x="68"
              y="18"
              width="72"
              height="143"
              rx="13"
              fill="#858D94"
            />
            <Rect
              x="70"
              y="19"
              width="69"
              height="140"
              rx="12"
              fill="url(#phone)"
            />
            <Rect
              x="76"
              y="26"
              width="36"
              height="38"
              rx="10"
              fill="#BDC2C7"
              stroke="#959DA3"
            />
            <Circle
              cx="86"
              cy="36"
              r="8"
              fill="#303B42"
              stroke="#9FA8B0"
              strokeWidth="2"
            />
            <Circle
              cx="101"
              cy="53"
              r="8"
              fill="#303B42"
              stroke="#9FA8B0"
              strokeWidth="2"
            />
            <Circle cx="86" cy="54" r="7" fill="#303B42" />
            <Circle cx="103" cy="35" r="3" fill="#F4EEE3" />
            <Path
              d="M101 95c-6-6-16-1-12 8 2 8 6 12 10 9 4 3 8-1 10-8-5-2-7-5-3-8z M101 93c0-5 4-8 7-8 0 5-3 8-7 8"
              fill="#A0A8AE"
            />
          </G>
          <G transform="rotate(10 151 100)">
            <Rect
              x="123"
              y="32"
              width="68"
              height="133"
              rx="13"
              fill="#394348"
            />
            <Rect
              x="126"
              y="35"
              width="62"
              height="127"
              rx="10"
              fill="url(#screen)"
            />
            <Path
              d="M126 141c38-3 10-95 62-92v96H126"
              fill="#6D8584"
              opacity="0.55"
            />
            <Path
              d="M126 151c40-20 14-71 62-78v83h-62"
              fill="#B7C4B8"
              opacity="0.8"
            />
            <Rect x="144" y="40" width="25" height="7" rx="4" fill="#253031" />
          </G>
        </G>
      ) : category === "laptop" ? (
        <G>
          <Path d="M39 32h162q6 0 6 6v102H33V38q0-6 6-6" fill="#909BA4" />
          <Rect x="35" y="34" width="170" height="105" rx="4" fill="#263139" />
          <Rect
            x="40"
            y="39"
            width="160"
            height="94"
            rx="2"
            fill="url(#screen)"
          />
          <Path
            d="M40 130 112 39h44l-70 94z"
            fill={blue ? "#B7CEE9" : "#D4E0D7"}
            opacity="0.42"
          />
          <Path d="m74 133 82-94h44v22l-54 72z" fill="#E3ECEE" opacity="0.25" />
          <Circle cx="120" cy="36" r="1" fill="#77818A" />
          <Path
            d="M33 140h174l22 17q-1 4-11 5H22q-10-1-11-5z"
            fill="url(#metal)"
          />
          <Path d="M11 157h218q-2 7-13 7H24q-11 0-13-7" fill="#B1BAC1" />
          <Path d="M45 143h150l7 9H37z" fill="#89949D" opacity="0.65" />
          <Path d="M97 153h46l3 5H94z" fill="#B6BFC6" />
          <Path
            d="M44 147h150 M53 144l-4 8 M67 144l-2 8 M80 144v8 M95 144v8 M111 144v8 M126 144v8 M141 144v8 M156 144l2 8 M171 144l3 8 M185 144l4 8"
            stroke="#E3E7EA"
            strokeWidth="1"
          />
        </G>
      ) : category === "keyboard" ? (
        <G>
          <Rect
            x="17"
            y="67"
            width="206"
            height="76"
            rx="8"
            fill="#D4DEE9"
            stroke="#8193A7"
          />
          {[0, 1, 2].map((row) =>
            Array.from({ length: 12 }, (_, col) => (
              <Rect
                key={row * 12 + col}
                x={25 + col * 16}
                y={75 + row * 14}
                width="13"
                height="10"
                rx="2"
                fill="#F8FAFD"
              />
            )),
          )}
          <Rect x="75" y="120" width="85" height="11" rx="2" fill="#F8FAFD" />
        </G>
      ) : category === "audio" ? (
        <G>
          <Rect x="64" y="83" width="116" height="74" rx="29" fill="#D7DEE3" />
          <Rect
            x="63"
            y="81"
            width="116"
            height="74"
            rx="29"
            fill="#FCFCFD"
            stroke="#D7DDE3"
          />
          <Path d="M67 106h108" stroke="#DDE3E8" />
          <Circle cx="121" cy="120" r="2" fill="#8CAA87" />
          <G transform="rotate(-15 82 58)">
            <Ellipse
              cx="82"
              cy="49"
              rx="16"
              ry="19"
              fill="#FFFFFF"
              stroke="#CBD3DA"
            />
            <Rect
              x="86"
              y="53"
              width="12"
              height="47"
              rx="6"
              fill="#F8FAFC"
              stroke="#CED5DB"
            />
            <Ellipse cx="74" cy="49" rx="5" ry="9" fill="#253139" />
            <Path d="M92 67v21" stroke="#D5DCE2" />
          </G>
          <G transform="rotate(16 156 52)">
            <Ellipse
              cx="156"
              cy="47"
              rx="16"
              ry="19"
              fill="#FFFFFF"
              stroke="#CBD3DA"
            />
            <Rect
              x="141"
              y="53"
              width="12"
              height="47"
              rx="6"
              fill="#F8FAFC"
              stroke="#CED5DB"
            />
            <Ellipse cx="164" cy="47" rx="5" ry="9" fill="#253139" />
          </G>
        </G>
      ) : (
        <G>
          <Rect
            x="63"
            y="20"
            width="110"
            height="140"
            rx="15"
            fill="url(#metal)"
          />
          <Rect x="63" y="25" width="110" height="133" rx="13" fill="#A5AFB8" />
          <Rect
            x="69"
            y="31"
            width="98"
            height="121"
            rx="9"
            fill="url(#screen)"
          />
          <Path d="m69 150 72-120h26v122z" fill="#C8D6DB" opacity="0.5" />
        </G>
      )}
    </Svg>
  );
}
export function Row({
  children,
  style,
}: {
  children: ReactNode;
  style?: ViewStyle;
}) {
  return (
    <View
      style={[{ flexDirection: "row", alignItems: "center", gap: 12 }, style]}
    >
      {children}
    </View>
  );
}
export const styles = StyleSheet.create({
  line: { height: 1, backgroundColor: C.line },
  section: { gap: 20 },
  title: { letterSpacing: -0.7 },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 16 },
  notice: {
    padding: 14,
    borderRadius: 12,
    backgroundColor: C.softBlue,
    gap: 8,
  },
});
