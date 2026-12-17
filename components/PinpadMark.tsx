import Image from "next/image";

/** Shared wordmark for the private workspace (map, tracker, admin, login). */
export function PinpadMark({
  size = 28,
  textClassName = "text-[17px] font-bold leading-none tracking-tight",
}: {
  size?: number;
  textClassName?: string;
}) {
  return (
    <span className="inline-flex items-center gap-2">
      <Image src="/pinpad.svg" alt="" width={size} height={size} priority />
      <span className={textClassName}>Pinpad</span>
    </span>
  );
}