import React from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { LessonView } from '../components/friends/LessonView';
import type { RootStackParamList } from '../navigation/RootNavigator';

export default function LessonScreen({ navigation, route }: NativeStackScreenProps<RootStackParamList, 'Lesson'>) {
  const { lessonKey, code } = route.params;
  return (
    <LessonView
      key={lessonKey}
      lessonKey={lessonKey}
      onOpenLesson={(next) => navigation.replace('Lesson', { lessonKey: next, code })}
      onFinish={() => (code ? navigation.replace('FriendLeagueHome', { code }) : navigation.goBack())}
    />
  );
}
