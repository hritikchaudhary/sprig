import Image from "next/image";

export function SprigMark() {
  return <Image src="/sprig.svg" width={32} height={36} unoptimized alt="" className="sprig-mark" />;
}

export function SprigWordmark() {
  return (
    <span className="brand">
      <SprigMark />
      Sprig
    </span>
  );
}
