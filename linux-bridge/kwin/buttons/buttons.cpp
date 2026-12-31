#include <effect/effect.h>
#include <effect/effecthandler.h>
#include <QDBusConnection>
#include <QDBusMessage>

namespace KWin {
class PaopaoButtons final : public Effect {
public:
    PaopaoButtons() {
        connect(effects, &EffectsHandler::mouseChanged, this,
                [](const QPointF &, const QPointF &, Qt::MouseButtons now, Qt::MouseButtons before) {
            if (now == before) return;
            uint mask = (now.testFlag(Qt::LeftButton) ? 1u : 0u)
                      | (now.testFlag(Qt::MiddleButton) ? 2u : 0u)
                      | (now.testFlag(Qt::RightButton) ? 4u : 0u);
            auto msg = QDBusMessage::createMethodCall(QStringLiteral("com.paopao.cursor"),
                QStringLiteral("/"), QStringLiteral("com.paopao.cursor"), QStringLiteral("Buttons"));
            msg.setAutoStartService(false);
            msg << mask;
            QDBusConnection::sessionBus().call(msg, QDBus::NoBlock);
        });
    }
    bool isActive() const override { return false; }
};
KWIN_EFFECT_FACTORY(PaopaoButtons, "metadata.json")
}
#include "buttons.moc"
