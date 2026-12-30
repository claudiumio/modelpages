import type { Model } from "../../schema/model";
import { fmtDateShort } from "./format";

type TitleModel = Pick<Model, "id" | "name" | "release_date">;

/** Two pages sharing a name need a title that tells them apart, even when they share a release day. */
export function modelPageTitle(model: TitleModel, models: TitleModel[]): string {
  const namesakes = models.filter((m) => m.name === model.name);
  if (namesakes.length <= 1) return `${model.name} — ModelPages`;
  const day = model.release_date;
  if (day && namesakes.filter((m) => m.release_date === day).length === 1) {
    return `${model.name} (${fmtDateShort(day)}) — ModelPages`;
  }
  return `${model.name} (${model.id}) — ModelPages`;
}
