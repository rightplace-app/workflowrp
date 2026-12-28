import React from "react";

export interface SectionProps {
  title?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}

export function Section({ title, className = "", children }: SectionProps) {
  return (
    <section className={`rpne-section ${className}`.trim()}>
      {title && <h3 className="rpne-section__title">{title}</h3>}
      <div className="rpne-stack">{children}</div>
    </section>
  );
}
