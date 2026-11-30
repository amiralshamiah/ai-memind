import { describe, expect, it } from 'vitest'
import { askedName, findPerson, whoIsText, type WhoPerson } from './whoIs'

const luisa: WhoPerson = { id: 'l', name: 'Luisa Brandt', relation: 'Ehefrau', notes: 'Ihr seid seit 1975 verheiratet. Sie liebt Rosen.', life_status: 'living', shown: true }
const julia: WhoPerson = { id: 'j', name: 'Julia Brandt', relation: 'Tochter', notes: null, life_status: 'living', shown: true }

describe('wer ist …', () => {
  it('finds the name in spoken questions', () => {
    expect(askedName('wer ist Luisa')).toBe('luisa')
    expect(askedName('Wer ist eigentlich Luisa?')).toBe('luisa')
    expect(askedName('kennst du Julia')).toBe('julia')
    expect(askedName('sag mir wer Luisa ist')).toBe('luisa')
    expect(askedName('erzähl mir von Luisa')).toBe('luisa')
    expect(askedName('erinnerst du dich an Luisa')).toBe('luisa')
    expect(askedName('wer war heute da')).toBeNull()
    expect(askedName('wo ist meine Brille')).toBeNull()
  })
  it('matches names however speech recognition spells them', () => {
    for (const q of ['wer ist Luisa', 'wer ist Louisa', 'wer ist Luise', 'wer ist Luiza Brandt']) expect(findPerson(q, [julia, luisa])?.id, q).toBe('l')
    expect(findPerson('wer ist Julia', [julia, luisa])?.id).toBe('j')
    expect(findPerson('wer ist Thomas', [julia, luisa])).toBeNull()
  })
  it('says the relation, the note only with consent', () => {
    expect(whoIsText(luisa)).toBe('Luisa ist deine Ehefrau. Ihr seid seit 1975 verheiratet.')
    expect(whoIsText({ ...luisa, shown: false })).toBe('Luisa ist deine Ehefrau.')
    expect(whoIsText({ ...luisa, life_status: 'deceased', notes: null })).toBe('Luisa war deine Ehefrau.')
  })
})
