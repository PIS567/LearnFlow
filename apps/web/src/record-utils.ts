export function localDate(d = new Date()) {
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
}
export function problem(error: unknown) {
  if (error instanceof Error) {
    if (error.message === "conflict") return "数据已更改，请刷新后重试。";
    if (error.name === "ZodError")
      return "请检查字段、来源、单位和数值范围，小数最多四位。";
    if (/[一-龥]/.test(error.message)) return error.message;
  }
  return "操作失败，请检查存储空间后重试。";
}
export function duration(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  return (
    (minutes ? minutes + " 分钟" : "") +
    (seconds % 60 || !minutes ? " " + (seconds % 60) + " 秒" : "")
  );
}
