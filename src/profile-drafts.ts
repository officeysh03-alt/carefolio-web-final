import type {
  DeviceProfile,
  PreparationId,
  ResaleConditionLevel,
} from "./profile";

// Uncommitted fields belong to the current app session and never enter backups.
export type ProfileDraft = Partial<{
  storage: string;
  battery: string;
  grade: DeviceProfile["grade"];
  usage: string;
  issues: string;
  resaleLevel: ResaleConditionLevel | "unchecked";
  defectDetails: string;
  repairQuote: string;
  preparation: PreparationId[];
}>;

export class ProfileDrafts {
  private readonly byDevice = new Map<string, ProfileDraft>();
  private readonly listeners = new Set<() => void>();

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  get(id: string) {
    return this.byDevice.get(id);
  }

  set(id: string, draft?: ProfileDraft) {
    if (draft) this.byDevice.set(id, draft);
    else if (!this.byDevice.delete(id)) return;
    for (const listener of this.listeners) listener();
  }
}
