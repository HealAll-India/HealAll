"use client";

import { type PointerEvent, useEffect, useRef, useState } from "react";
import { RotateCw, Undo2 } from "lucide-react";

import { type Box, drawCovered } from "@/lib/identity/cover";

interface Props {
  picture: HTMLCanvasElement;
  boxes: readonly Box[];
  onChange: (boxes: Box[]) => void;
  /** Turn the picture, and its boxes, a quarter to the right. */
  onTurn: () => void;
}

interface Point {
  x: number;
  y: number;
}

/** Smaller than this share of the picture, a stroke counts as a tap. */
const TAP = 0.02;

/**
 * Draw black boxes on the ID: drag across the number, or tap two opposite
 * corners for anyone who can't drag.
 */
export function CoverEditor({ picture, boxes, onChange, onTurn }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const startRef = useRef<Point | null>(null);
  const [corner, setCorner] = useState<Point | null>(null);
  const [draft, setDraft] = useState<Box | null>(null);

  useEffect(() => {
    if (canvasRef.current) drawCovered(picture, draft ? [...boxes, draft] : boxes, canvasRef.current);
  }, [picture, boxes, draft]);

  function at(e: PointerEvent<HTMLCanvasElement>): Point {
    const rect = e.currentTarget.getBoundingClientRect();
    const share = (value: number) => Math.min(1, Math.max(0, value));
    return { x: share((e.clientX - rect.left) / rect.width), y: share((e.clientY - rect.top) / rect.height) };
  }

  const boxOf = (a: Point, b: Point): Box => ({ x1: a.x, y1: a.y, x2: b.x, y2: b.y });

  function finish(e: PointerEvent<HTMLCanvasElement>) {
    const start = startRef.current;
    startRef.current = null;
    setDraft(null);
    if (!start) return;
    const end = at(e);
    if (Math.abs(end.x - start.x) > TAP || Math.abs(end.y - start.y) > TAP) {
      setCorner(null);
      onChange([...boxes, boxOf(start, end)]);
    } else if (corner) {
      setCorner(null);
      onChange([...boxes, boxOf(corner, end)]);
    } else {
      setCorner(end);
    }
  }

  return (
    <div className="idv-cover">
      <div className="idv-cover__frame">
        <canvas
          ref={canvasRef}
          className="idv-cover__canvas"
          role="img"
          aria-label={`Your ID, with ${boxes.length} covered ${boxes.length === 1 ? "area" : "areas"}`}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            startRef.current = at(e);
          }}
          onPointerMove={(e) => {
            if (startRef.current) setDraft(boxOf(startRef.current, at(e)));
          }}
          onPointerUp={finish}
          onPointerCancel={() => {
            startRef.current = null;
            setDraft(null);
          }}
        />
        {corner ? (
          <span
            className="idv-cover__corner"
            style={{ left: `${corner.x * 100}%`, top: `${corner.y * 100}%` }}
            aria-hidden="true"
          />
        ) : null}
      </div>
      <div className="idv-cover__bar">
        <p className="idv-hint" role="status">
          {corner ? "Now tap the opposite corner." : "Drag across the number, or tap two opposite corners of it."}
        </p>
        <button
          type="button"
          className="ghost btn-sm"
          onClick={() => {
            setCorner(null);
            onTurn();
          }}
        >
          <RotateCw size={16} aria-hidden="true" />
          Turn
        </button>
        <button
          type="button"
          className="ghost btn-sm"
          disabled={boxes.length === 0 && !corner}
          onClick={() => {
            if (corner) setCorner(null);
            else onChange(boxes.slice(0, -1));
          }}
        >
          <Undo2 size={16} aria-hidden="true" />
          Undo
        </button>
      </div>
    </div>
  );
}
