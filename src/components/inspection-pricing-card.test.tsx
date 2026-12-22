// @vitest-environment jsdom

import { fireEvent, render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { InspectionPricingCard } from "@/components/inspection-pricing-card"
import type { Technician } from "@/types"

function renderCard(matrix: Technician["pricingMatrix"]) {
  const onChange = vi.fn()
  render(<InspectionPricingCard matrix={matrix} onChange={onChange} />)
  return { onChange }
}

describe("InspectionPricingCard", () => {
  it("starts enabled with a $0 default markup", () => {
    const { onChange } = renderCard(undefined)

    const toggle = screen.getByRole("checkbox", { name: /Ofrezco este servicio/i })
    expect((toggle as HTMLInputElement).checked).toBe(true)
    expect((screen.getByLabelText("Mark-up (UYU)") as HTMLInputElement).value).toBe("0")
    expect(screen.getAllByText(/350/).length).toBeGreaterThan(0)

    fireEvent.click(toggle)

    expect(onChange).toHaveBeenCalledWith({
      inspection: {
        "modelo-no-listado": {
          price: 0,
          currency: "UYU",
          isAvailable: false,
        },
      },
    })
  })

  it("respects an explicit opt-out", () => {
    const { onChange } = renderCard({
      inspection: {
        "modelo-no-listado": {
          price: 0,
          currency: "UYU",
          isAvailable: false,
        },
      },
    })

    const toggle = screen.getByRole("checkbox", { name: /Ofrezco este servicio/i })
    expect((toggle as HTMLInputElement).checked).toBe(false)
    expect(screen.queryByLabelText("Mark-up (UYU)")).toBeNull()
    expect(screen.getByText(/mark-up por defecto es/i)).toBeTruthy()

    fireEvent.click(toggle)
    expect(onChange).toHaveBeenCalledWith({
      inspection: {
        "modelo-no-listado": {
          price: 0,
          currency: "UYU",
          isAvailable: true,
        },
      },
    })
  })

  it("lets the technician update the markup and previews the customer total", () => {
    const { onChange } = renderCard({
      inspection: {
        "modelo-no-listado": {
          price: 150,
          currency: "UYU",
          isAvailable: true,
        },
      },
    })

    expect(screen.getByText(/Total para el cliente/i)).toBeTruthy()
    expect(screen.getAllByText(/500/).length).toBeGreaterThan(0)

    fireEvent.change(screen.getByLabelText("Mark-up (UYU)"), {
      target: { value: "250" },
    })

    expect(onChange).toHaveBeenCalledWith({
      inspection: {
        "modelo-no-listado": {
          price: 250,
          currency: "UYU",
          isAvailable: true,
        },
      },
    })

    fireEvent.click(screen.getByRole("checkbox", { name: /Ofrezco este servicio/i }))
    expect(onChange).toHaveBeenLastCalledWith({
      inspection: {
        "modelo-no-listado": {
          price: 150,
          currency: "UYU",
          isAvailable: false,
        },
      },
    })
  })
})
