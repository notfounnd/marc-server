import * as React from "react";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import type { Translate } from "./types.js";

/**
 * The row with one switch that every preference shares. The title and the hint are keys the caller hands over
 * and this row translates. Each switch saves at once.
 */
export function SwitchSettingField({
  id,
  title,
  hint,
  checked,
  onSave,
  t
}: {
  id: string;
  title: string;
  hint: string;
  checked: boolean;
  onSave: (checked: boolean) => Promise<void>;
  t: Translate;
}) {
  return (
    <div className="workspace-settings-cycles-row">
      <div className="workspace-settings-cycles-text">
        <Label htmlFor={id}>{t(title)}</Label>
        <small>{t(hint)}</small>
      </div>
      <Switch
        id={id}
        checked={checked}
        onCheckedChange={(next: boolean) => void onSave(next)}
      />
    </div>
  );
}
