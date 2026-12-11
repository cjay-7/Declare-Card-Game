// Friendly default names for guests, e.g. "Swift Otter 42"
const ADJECTIVES = ["Swift", "Clever", "Lucky", "Bold", "Calm", "Sly", "Brave", "Witty", "Sunny", "Keen"];
const ANIMALS = ["Otter", "Fox", "Heron", "Lynx", "Panda", "Falcon", "Badger", "Gecko", "Raven", "Moose"];

const pick = (list) => list[Math.floor(Math.random() * list.length)];

export function generateGuestName() {
  return `${pick(ADJECTIVES)} ${pick(ANIMALS)} ${10 + Math.floor(Math.random() * 90)}`;
}
