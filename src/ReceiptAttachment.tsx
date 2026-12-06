import React from "react";
import { Image, Platform, Pressable, ScrollView, View } from "react-native";
import type { Receipt } from "./domain";
import { C, Icon, Txt } from "./ui";

export function isPdfReceipt(receipt?: Receipt) {
  return receipt?.uri?.startsWith("data:application/pdf;") === true;
}

export function ReceiptAttachment({
  receipt,
  height,
  zoomable = false,
}: {
  receipt: Receipt;
  height: number;
  zoomable?: boolean;
}) {
  const [failedUri, setFailedUri] = React.useState<string>();
  const [expandedUri, setExpandedUri] = React.useState<string>();
  const [nativeSize, setNativeSize] = React.useState({ width: 900, height: 900 });
  if (!receipt.uri) return null;
  if (isPdfReceipt(receipt)) {
    return (
      <View
        style={{
          alignItems: "center",
          gap: 6,
          padding: 18,
          backgroundColor: C.bg,
          borderRadius: 12,
        }}
      >
        <Icon name="receipt" size={28} color={C.blue} />
        <Txt weight="600">PDF 원본 첨부됨</Txt>
      </View>
    );
  }
  if (failedUri === receipt.uri) {
    return (
      <View
        style={{ padding: 16, borderRadius: 12, backgroundColor: C.bg, gap: 4 }}
      >
        <Txt weight="600">이 사진을 미리 볼 수 없어요.</Txt>
        <Txt size={15} color={C.muted}>
          저장한 원본은 내보내서 확인할 수 있어요.
        </Txt>
      </View>
    );
  }
  const preview = (
    <Image
      source={{ uri: receipt.uri }}
      onError={() => setFailedUri(receipt.uri)}
      accessibilityLabel="첨부한 영수증 이미지"
      onLoad={Platform.OS === "web" ? undefined : event => {
        const { width, height: imageHeight } = event.nativeEvent.source;
        if (width > 0 && imageHeight > 0) setNativeSize({ width, height: imageHeight });
      }}
      resizeMode="contain"
      style={{ width: "100%", height, borderRadius: 12, backgroundColor: C.bg }}
    />
  );
  if (!zoomable) return preview;
  const expanded = expandedUri === receipt.uri;
  return (
    <View style={{ gap: 8 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        onPress={() => setExpandedUri(expanded ? undefined : receipt.uri)}
        style={{ alignSelf: "flex-start", padding: 10, borderRadius: 8, backgroundColor: C.softBlue }}
      >
        <Txt size={15} color={C.blue} weight="600">{expanded ? "원본 축소" : "원본 확대"}</Txt>
      </Pressable>
      {!expanded ? preview : Platform.OS === "web" ? (
        <div role="region" aria-label="확대한 영수증 원본" tabIndex={0}
          style={{ overflow: "auto", height: "min(52vh, 460px)", borderRadius: 8, backgroundColor: C.bg }}>
          <img src={receipt.uri} alt="확대한 영수증 이미지" onError={() => setFailedUri(receipt.uri)}
            style={{ display: "block", minWidth: "100%", maxWidth: "none", height: "auto" }} />
        </div>
      ) : (
        <ScrollView horizontal>
          <Image source={{uri: receipt.uri}} accessibilityLabel="확대한 영수증 이미지"
            style={nativeSize} resizeMode="contain" onError={() => setFailedUri(receipt.uri)} />
        </ScrollView>
      )}
    </View>
  );
}
