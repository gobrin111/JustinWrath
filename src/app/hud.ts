import type { ClientSession, EndReason, View } from '../net/client.ts'
import { type Score, ranking } from '../sim/game.ts'
import { type HeliState, PILOT } from '../sim/heli.ts'
import { weaponOf } from '../sim/player.ts'
import { type Rules, arsenal } from '../sim/rules.ts'

export const byId = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id)
  if (!el) throw new Error(`Missing #${id}`)
  return el as T
}

export const END_TEXT: Record<EndReason, string> = {
  full: 'That match is full.',
  version: 'You and the host are running different versions. Both reload the page.',
  timeout: 'The host stopped hearing from you.',
  closed: 'The host left, so the match is over.',
  'host-timeout': 'Lost the connection to the host.',
  left: 'You left the match.',
  'map-error': 'The map could not be loaded.',
}

const flash = (id: string, ms: number): void => {
  byId(id).animate([{ opacity: 1 }, { opacity: 0 }], { duration: ms, easing: 'ease-in' })
}

/** Text and bars over the game. Only touches the page when a value changes. */
export class Hud {
  #last = new Map<string, string>()
  #killedBy = ''

  hit(): void { flash('hitmarker', 220) }
  hurt(): void { flash('hurt', 450) }

  kill(client: ClientSession, killer: number | null, victim: number, weapon: string | null, headshot: boolean): void {
    const name = (id: number) => client.scores.find((s) => s.id === id)?.name ?? '?'
    const gun = client.rules && arsenal(client.rules).find((w) => w.id === weapon)?.name
    const line = document.createElement('div')
    line.textContent = killer === null
      ? `${name(victim)} ${gun ? 'blew themselves up' : weapon === 'crash' ? 'crashed' : 'fell'}`
      : `${name(killer)} › ${name(victim)}  (${gun}${headshot ? ', headshot' : ''})`
    byId('feed').append(line)
    setTimeout(() => line.remove(), 5000)
    if (victim === client.id) this.#killedBy = killer === null ? 'You took yourself out' : `Killed by ${name(killer)}`
  }

  update(client: ClientSession, view: View, rules: Rules, showScores: boolean, boardable?: HeliState): void {
    const { self } = view
    const heli = self?.vehicle ? view.helis.find((h) => h.id === self.vehicle) : undefined
    this.#text('prompt', boardable ? `[E] ${boardable.crew[PILOT] ? 'Get on the gun' : 'Fly the helicopter'}` : '')
    const me = client.scores.find((s) => s.id === client.id)
    const ranked = ranking(client.scores, rules)
    const waiting = view.phase === 'waiting'
    const seconds = Math.ceil(view.secondsLeft)
    this.#text('clock', waiting ? '' : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`)
    const leader = ranked[0]
    this.#text('leader', waiting ? 'Waiting for another player' : !leader || leader.kills === 0 ? '' : `Leading: ${leader.name}`)

    if (self) {
      const weapon = weaponOf(self, rules)
      // Aboard, what matters is the hull.
      const health = heli ? heli.health / rules.heli.health : self.health / rules.maxHealth
      this.#text('health', String(heli?.health ?? self.health))
      this.#set('fill', String(health), () => {
        const fill = byId('health-fill')
        fill.style.transform = byId('health-trail').style.transform = `scaleX(${health})`
        fill.style.background = health > 0.5 ? '#4fae5b' : health > 0.25 ? '#e6a532' : '#e35252'
      })
      this.#text('weapon-name', self.reload > 0 ? 'Reloading…' : self.guarding ? 'Deflecting' : weapon.name)
      this.#set('ammo', `${weapon.id}:${self.ammo}`, () => {
        if (weapon.melee) byId('ammo').replaceChildren()
        else if (weapon.magazine > 12) byId('ammo').replaceChildren(`${self.ammo} / ${weapon.magazine}`)
        else byId('ammo').replaceChildren(...Array.from({ length: weapon.magazine }, (_, i) => {
          const pip = document.createElement('i')
          pip.className = `${weapon.splash ? 'big' : ''} ${i < self.ammo ? '' : 'used'}`
          return pip
        }))
      })
      const next = rules.ladder[self.tier + 1]
      const goal = next ? `for the ${next.name}` : 'to win'
      this.#text('progress', heli ? this.#flight(heli, self.seat)
        : rules.freeWeapons ? rules.ladder.map((w, i) => `[${i + 1}] ${w.name}`).join('   ')
        : waiting || !me ? '' : `${me.progress} / ${rules.killsPerTier} kills ${goal}`)
    }

    const winner = client.scores.find((s) => s.id === client.winner)
    this.#text('banner',
      view.phase === 'ended' ? `${winner ? `${winner.name} wins!` : 'Match over'}\nNext match in ${seconds}`
      : self && !self.alive ? this.#killedBy : '')

    const open = showScores || view.phase === 'ended'
    byId('scores').hidden = !open
    if (open) this.#set('scores', JSON.stringify(ranked), () => this.#scores(ranked, client.id, rules))
  }

  #flight(h: HeliState, seat: number): string {
    const speed = Math.round(Math.hypot(h.vel.x, h.vel.z) * 3.6)
    const numbers = `${Math.max(0, Math.round(h.pos.y - 1.35))} m up   ${speed} km/h`
    return `${numbers}\n[E] Leave   ${seat === PILOT ? '[2] Gun   [V] Camera' : '[1] Fly'}`
  }

  #scores(ranked: Score[], me: number | null, rules: Rules): void {
    const row = (cells: string[], tag: 'th' | 'td') => {
      const tr = document.createElement('tr')
      for (const c of cells) tr.append(Object.assign(document.createElement(tag), { textContent: c }))
      return tr
    }
    byId('scores').replaceChildren(row(['Player', 'Weapon', 'Kills', 'Deaths'], 'th'), ...ranked.map((s) => {
      const tr = row([s.name, `${rules.ladder[s.tier]?.name}${rules.freeWeapons ? '' : ` (${s.progress}/${rules.killsPerTier})`}`, `${s.kills}`, `${s.deaths}`], 'td')
      if (s.id === me) tr.className = 'me'
      return tr
    }))
  }

  #text(id: string, value: string): void { this.#set(id, value, () => { byId(id).textContent = value }) }
  #set(key: string, value: string, apply: () => void): void {
    if (this.#last.get(key) === value) return
    this.#last.set(key, value)
    apply()
  }
}
