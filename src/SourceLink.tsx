import React from "react";
import { Linking, Platform, Pressable, View } from "react-native";
import { C, Txt, font } from "./ui";

export function SourceLink({
  url,
  label,
  notify,
}: {
  url: string;
  label: string;
  notify: (message: string) => void;
}) {
  if (Platform.OS === "web") {
    return (
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={label}
        style={{
          color: C.blue,
          fontFamily: font,
          fontSize: 15,
          lineHeight: 1.7,
          fontWeight: 600,
          overflowWrap: "anywhere",
        }}
      >
        {label} ↗
      </a>
    );
  }
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={label}
      onPress={() =>
        Linking.openURL(url).catch(() =>
          notify("공식 페이지를 열 수 없어요. 연결을 확인해 주세요."),
        )
      }
    >
      <Txt size={15} color={C.blue} weight="600">
        {label} ↗
      </Txt>
    </Pressable>
  );
}

export function ServiceLink(props: Parameters<typeof SourceLink>[0]) {
  return (
    <View style={{ gap: 2 }}>
      <SourceLink {...props} />
      {Platform.OS === "web" && (
        <Txt size={13} color={C.muted}>제조사 사이트가 새 탭에서 열려요.</Txt>
      )}
    </View>
  );
}
