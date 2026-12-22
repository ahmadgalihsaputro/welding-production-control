import type { NextFunction, Request, Response } from 'express'
import jwt from 'jsonwebtoken'
import { env } from '../config/env.js'
import { prisma } from '../shared/prisma.js'
import type { AreaKey, PartSkillKey, WorkAreaKey } from '../shared/queueAccess.js'
import { effectiveShiftForUser } from '../shared/effectiveShift.js'

export interface AuthenticatedRequest extends Request {
  user?: {
    id: string
    employeeId: string
    username: string
    name: string
    role: string
    roleLabel: string
    line: string
    areas: AreaKey[]
    partSkills: PartSkillKey[]
    workAreas: WorkAreaKey[]
    effectiveShift: 1 | 2 | null
  }
}

function buildAreas(user: {
  workAreas: Array<{ workArea: { line: string; type: string } }>
  partSkills: Array<{ part: { partNumber: string; line: string; type: string } }>
}): AreaKey[] {
  const grouped = new Map<string, AreaKey>()
  for (const skill of user.partSkills) {
    if (skill.part.type !== 'Assy' && skill.part.type !== 'Sub_Assy') continue
    const key = `${skill.part.line}:${skill.part.type}`
    const area = grouped.get(key) ?? {
      line: skill.part.line,
      type: skill.part.type,
      partNumbers: [],
    }
    area.partNumbers.push(skill.part.partNumber)
    grouped.set(key, area)
  }
  if (grouped.size > 0) return Array.from(grouped.values())
  return user.workAreas.map((assignment) => ({
    line: assignment.workArea.line,
    type: assignment.workArea.type,
    partNumbers: [],
  }))
}

function buildWorkAreas(user: {
  workAreas: Array<{ workArea: WorkAreaKey }>
}): WorkAreaKey[] {
  return user.workAreas.map(({ workArea }) => ({
    line: workArea.line,
    type: workArea.type,
    process: workArea.process,
  }))
}

export function authenticate(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization
  if (!header?.startsWith('Bearer ')) {
    return res.status(401).json({ message: 'Missing or invalid authorization header.' })
  }

  try {
    const token = header.slice(7)
    const payload = jwt.verify(token, env.jwtSecret) as { sub: string }
    prisma.user
      .findUnique({
        where: { id: payload.sub },
        include: {
          workAreas: { include: { workArea: true } },
          partSkills: { include: { part: true } },
        },
      })
      .then((user) => {
        if (!user || user.status !== 'active') {
          return res.status(401).json({ message: 'User is inactive or not found.' })
        }
        req.user = {
          id: user.id,
          employeeId: user.employeeId,
          username: user.username,
          name: user.name,
          role: user.role,
          roleLabel: user.roleLabel,
          line: user.line,
          areas: buildAreas(user),
          workAreas: buildWorkAreas(user),
          partSkills: user.partSkills.map((skill) => ({
            line: skill.part.line,
            type: skill.part.type,
            partNumber: skill.part.partNumber,
          })),
          effectiveShift: effectiveShiftForUser(user),
        }
        next()
      })
      .catch(next)
  } catch {
    return res.status(401).json({ message: 'Invalid or expired token.' })
  }
}

export function requireRole(...roles: string[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ message: 'You do not have permission to perform this action.' })
    }
    next()
  }
}
