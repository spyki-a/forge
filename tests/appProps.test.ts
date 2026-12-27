import { describe, expect, it } from 'vitest'
import {
  APP_PROP_FILES,
  APP_PROP_GROUPS,
  APP_PROPS_FOLDER,
  appPropGroup,
  isAppProp,
  KIND_DIRS,
  libraryIsEmpty,
  type AssetCatalog,
  type AssetKind,
  type CatalogEntry
} from '@shared/assets/catalog'

/*
 * The props that ship inside the app: their names, their groups in the Props
 * drawer, and the question "is this one of them?". That the names are the
 * files git tracks and the build packs is tests/packaging.test.ts's.
 */

const MAC = '/Applications/3dit.app/Contents/Resources/assets'
const WIN = 'C:\\Users\\me\\AppData\\Local\\Programs\\3dit\\resources\\assets'

const entry = (file: string, kind: AssetKind = 'prop'): CatalogEntry => ({ id: file, kind, name: 'x', file, tags: [], meta: {} })
const catalogOf = (...entries: CatalogEntry[]): AssetCatalog => ({ version: 1, generatedAt: '', scannedFrom: '/', entries })

/** The names 0.1.0-beta.2 ships. A project holds one by its absolute path, so none may ever leave the list; new ones need no line here. */
const SHIPPED = `
  ai_chip airplane arrow at_sign baby_bottle badge balloons battery bed bell bitcoin bomb book bouquet brain
  bread browser bug burger cake calendar camera car cash_stack cat champagne chart_down chart_up chat_bubble
  check clapperboard clock cloud code coffee_cup coin cooking_pot cricket_bat cross crown cursor database
  dinner_plate diya dog dollar_sign dress dumbbell email exclamation eyes family film_roll fire football
  game_controller garland gear gem gift globe hammer handbag handshake hashtag headphones heart house
  hundred ice_cream key lamp laptop lightbulb lightning link lipstick lock magnet magnifying_glass map_pin
  medal megaphone microphone money_bag moon music_note necklace neural_net package party_popper pencil
  perfume phone photo_prints piggy_bank pizza plant play price_tag question rain_cloud rice_bowl ring_light
  rings robot rocket scissors shopping_bag shopping_cart siren skull sneaker snowflake sofa sparkles star
  stopwatch storefront suitcase sun sunglasses target tea_glass teddy_bear thumbs_down thumbs_up ticket
  toggle tree trophy tshirt umbrella vr_headset warning water_bottle waving_hand wifi
`.trim().split(/\s+/)

describe('the names of the app’s own props', () => {
  it('still hold every name that has shipped', () => {
    expect(SHIPPED).toHaveLength(138)
    for (const name of SHIPPED) expect(APP_PROP_FILES as readonly string[], name).toContain(`${name}.png`)
  })

  it('are plain file names both systems take, each once', () => {
    expect(new Set(APP_PROP_FILES).size).toBe(APP_PROP_FILES.length)
    for (const name of APP_PROP_FILES) expect(name).toMatch(/^[a-z]+(_[a-z]+)*\.png$/)
  })

  it('their folder is not one the ordinary walk lists, so the scan has one way to list them', () => {
    expect(Object.values(KIND_DIRS).flat()).not.toContain(APP_PROPS_FOLDER)
  })
})

describe('the groups of the Props drawer', () => {
  it('stand in the decided order', () => {
    // The order is what is shown, so it is asserted as one.
    expect(APP_PROP_GROUPS.map((group) => group.label)).toEqual([
      'Hype', 'Reactions', 'Money', 'Ideas', 'Tech', 'Creator', 'Celebrations',
      'Food', 'Style', 'Home and shop', 'Nature', 'Life', 'Travel and sport'
    ])
  })

  it('each open with the pictures decided for them, in that order; a new one goes after these', () => {
    // An order that is shown, so asserted as one: the first row of four of each.
    expect(APP_PROP_GROUPS.map((group) => group.files.slice(0, 4).map((file) => file.replace('.png', '')))).toEqual([
      ['fire', 'rocket', 'hundred', 'lightning'],
      ['heart', 'thumbs_up', 'thumbs_down', 'check'],
      ['cash_stack', 'money_bag', 'coin', 'bitcoin'],
      ['lightbulb', 'brain', 'target', 'magnet'],
      ['robot', 'ai_chip', 'sparkles', 'neural_net'],
      ['phone', 'camera', 'microphone', 'megaphone'],
      ['rings', 'cake', 'champagne', 'bouquet'],
      ['coffee_cup', 'tea_glass', 'bread', 'pizza'],
      ['dress', 'tshirt', 'sneaker', 'handbag'],
      ['house', 'bed', 'sofa', 'lamp'],
      ['sun', 'moon', 'rain_cloud', 'umbrella'],
      ['family', 'waving_hand', 'handshake', 'baby_bottle'],
      ['airplane', 'car', 'suitcase', 'map_pin']
    ])
  })

  it('hold every name exactly once, and no name that is not one of the app’s', () => {
    const grouped = APP_PROP_GROUPS.flatMap((group): string[] => [...group.files])
    for (const name of APP_PROP_FILES) expect(grouped.filter((g) => g === name), name).toHaveLength(1)
    for (const name of grouped) expect(APP_PROP_FILES as readonly string[], name).toContain(name)
  })

  it('answer for a file by its name, only in the app’s own folder', () => {
    for (const { label, files } of APP_PROP_GROUPS) {
      for (const name of files) {
        expect(appPropGroup(`${MAC}/app_props/${name}`), name).toBe(label)
        expect(appPropGroup(`${WIN}\\app_props\\${name}`), name).toBe(label)
      }
    }
    // The person's own fire, the pack's, one deeper, one with no folder, and a file the app never shipped.
    for (const file of ['/Users/me/props/fire.png', `${MAC}/library/props_3d/fire.png`, `${MAC}/app_props/sub/fire.png`, 'fire.png', `${MAC}/app_props/x.png`]) {
      expect(appPropGroup(file), file).toBeUndefined()
    }
  })
})

describe('isAppProp', () => {
  it('is a prop straight inside the app’s folder, with either separator', () => {
    expect(isAppProp(entry(`${MAC}/app_props/fire.png`))).toBe(true)
    expect(isAppProp(entry(`${WIN}\\app_props\\fire.png`))).toBe(true)
  })

  it('is nothing else', () => {
    for (const file of [
      `${MAC}/library/props_3d/fire_3d.png`,
      `${WIN}\\library\\props_3d\\fire.png`,
      `${MAC}/app_props/sub/fire.png`,
      '/Users/app_props/props/fire.png',
      '/lib/my_app_props/fire.png',
      '/lib/app_props',
      'app_props.png',
      'fire.png'
    ]) expect(isAppProp(entry(file)), file).toBe(false)
    // The kind is asked too.
    expect(isAppProp(entry(`${MAC}/app_props/fire.png`, 'sticker'))).toBe(false)
  })
})

describe('libraryIsEmpty', () => {
  const app = APP_PROP_FILES.map((name) => entry(`${MAC}/app_props/${name}`))

  it('does not count the app’s own props, and counts one from the pack', () => {
    expect(libraryIsEmpty(catalogOf(...app))).toBe(true)
    expect(libraryIsEmpty(catalogOf(...app, entry('library/props_3d/holographic_badge_3d.png')))).toBe(false)
  })
})
