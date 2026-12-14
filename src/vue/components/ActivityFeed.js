import { AchievementBadge } from './AchievementBadge.js';

export const ActivityFeed = {
  name: 'ActivityFeed',
  components: { AchievementBadge },
  props: ['activityGroups', 't'],
  template: `
    <section class="home-activity-feed">
      <template v-if="activityGroups?.length">
        <section v-for="group in activityGroups" :key="group.label" class="home-activity-group">
          <h3>{{ group.label }}</h3>
          <article v-for="item in group.items" :key="item.id" class="home-activity-item" :class="'home-activity-item--' + item.type">
            <achievement-badge v-if="item.achievement" :achievement="item.achievement" size="small" />
            <span v-else class="home-activity-dot"></span>
            <div>
              <strong>{{ item.title }}</strong>
              <p>{{ item.meta }}</p>
            </div>
          </article>
        </section>
      </template>
      <p v-else class="home-empty-hint">{{ t.noNotificationsYet }}</p>
    </section>
  `
};
