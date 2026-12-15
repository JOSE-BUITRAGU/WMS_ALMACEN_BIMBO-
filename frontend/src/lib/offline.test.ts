import { beforeEach, describe, expect, it, vi } from "vitest";

const { createMock } = vi.hoisted(() => ({ createMock: vi.fn() }));

vi.mock("./pb", () => ({
  backendConfig: { mode: "cloud-sql" },
  pb: {
    collection: () => ({ create: createMock }),
  },
}));

import { crearResiliente } from "./offline";

describe("cola offline en modalidad cloud-sql", () => {
  const setItem = vi.fn();

  beforeEach(() => {
    createMock.mockReset();
    setItem.mockReset();
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: { getItem: vi.fn(() => null), setItem },
    });
  });

  it("no persiste la operación cuando el dispositivo está sin conexión", async () => {
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: { onLine: false },
    });

    await expect(crearResiliente("dispatches", { cantidad: 1 })).rejects.toThrow(
      "la operación no se guardó",
    );
    expect(createMock).not.toHaveBeenCalled();
    expect(setItem).not.toHaveBeenCalled();
  });

  it("envía la operación a la API cuando hay conexión", async () => {
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: { onLine: true },
    });
    createMock.mockResolvedValue({ id: "remote-1" });

    await expect(crearResiliente("dispatches", { cantidad: 1 })).resolves.toMatchObject({
      encolado: false,
      record: { id: "remote-1" },
    });
    expect(createMock).toHaveBeenCalledTimes(1);
    expect(setItem).not.toHaveBeenCalled();
  });
});
