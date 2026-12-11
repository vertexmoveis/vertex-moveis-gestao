import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { badRequest, getClientIp, requireRole, serverError, serviceUnavailable } from '@/lib/security'
import { rateLimit, RateLimitUnavailableError } from '@/lib/rate-limit'
import { moneyValue } from '@/lib/money'
import { isPaymentMethod } from '@/lib/payment-methods'
import { syncProjectReceiptWorkflow } from '@/lib/project-receipt-workflow'

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; paymentId: string }> }
) {
  const auth = await requireRole(['ADMIN', 'MANAGER'])
  if (!auth.ok) return auth.response

  const { id, paymentId } = await params
  const limited = await rateLimit(`api:payments:patch:${auth.user.id}:${paymentId}:${getClientIp(req)}`, 60, 60 * 1000).catch((error) => {
    if (error instanceof RateLimitUnavailableError) return null
    throw error
  })
  if (!limited) return serviceUnavailable()
  if (!limited.allowed) return NextResponse.json({ error: 'Too many requests' }, { status: 429 })

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return badRequest()
  }

  const paid = typeof body === 'object' && body !== null && 'paid' in body && typeof body.paid === 'boolean'
    ? body.paid
    : null
  const paymentMethod = typeof body === 'object' && body !== null && 'paymentMethod' in body ? body.paymentMethod : undefined
  if (paid === null) return badRequest()
  if (paid && paymentMethod !== undefined && paymentMethod !== null && !isPaymentMethod(paymentMethod)) return badRequest()

  try {
    const updated = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Project" WHERE "id" = ${id} FOR UPDATE`
      const payment = await tx.projectPayment.findFirst({
        where: {
          id: paymentId,
          projectId: id,
          project: {
            archivedAt: null,
            ...(auth.user.role === 'ADMIN' ? {} : { managerId: auth.user.id }),
          },
        },
        select: { id: true, type: true, receiptAllocations: { select: { id: true }, take: 1 } },
      })
      if (!payment) return null
      if (payment.receiptAllocations.length) throw new Error('FINANCE_LEDGER')

      const nextPayment = await tx.projectPayment.update({
        where: { id: paymentId },
        data: {
          paidAt: paid ? new Date() : null,
          paymentMethod: paid ? (isPaymentMethod(paymentMethod) ? paymentMethod : 'PIX') : null,
        },
        select: {
          id: true,
          installmentNumber: true,
          type: true,
          amount: true,
          dueDate: true,
          paidAt: true,
          paymentMethod: true,
          createdAt: true,
          updatedAt: true,
        },
      })

      await tx.paymentHistory.create({
        data: {
          paymentId,
          userId: auth.user.id,
          action: paid ? 'RECEIVED' : 'REOPENED',
          method: nextPayment.paymentMethod,
          amount: nextPayment.amount,
        },
      })
      await tx.activityLog.create({
        data: {
          userId: auth.user.id,
          projectId: id,
          action: paid ? 'Pagamento recebido' : 'Pagamento reaberto',
          details: `Parcela ${nextPayment.installmentNumber || 'entrada'} - R$ ${moneyValue(nextPayment.amount).toFixed(2)}`,
        },
      })

      const receivedCount = await tx.projectPayment.count({ where: { projectId: id, paidAt: { not: null } } })
      if (!paid && payment.type === 'DOWN_PAYMENT' && receivedCount === 0) {
        await tx.project.update({ where: { id }, data: { paymentConfirmedAt: null } })
      }
      await syncProjectReceiptWorkflow(tx, id)
      return nextPayment
    })
    if (!updated) return NextResponse.json({ error: 'Not found' }, { status: 404 })

    return NextResponse.json({
      ...updated,
      dueDate: updated.dueDate.toISOString(),
      paidAt: updated.paidAt?.toISOString() || null,
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
    })
  } catch (error) {
    if (error instanceof Error && error.message === 'FINANCE_LEDGER') return NextResponse.json({ error: 'Este recebimento tem histórico financeiro. Registre ou estorne pelo Financeiro.' }, { status: 409 })
    return serverError()
  }
}
