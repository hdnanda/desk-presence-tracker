package com.deskpresence.tracker

import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.content.Context
import android.graphics.Color
import android.graphics.Outline
import android.graphics.Typeface
import android.util.AttributeSet
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.ViewOutlineProvider
import android.view.animation.AccelerateInterpolator
import android.view.animation.DecelerateInterpolator
import android.widget.FrameLayout
import android.widget.TextView

/**
 * Mechanical split-flap Flip Card View matching the web app's CSS flip animation.
 */
class FlipCardView @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null,
    defStyleAttr: Int = 0
) : FrameLayout(context, attrs, defStyleAttr) {

    private val topStaticText: TextView
    private val bottomStaticText: TextView
    private val topLeafText: TextView
    private val bottomLeafText: TextView

    private val topStaticHalf: FrameLayout
    private val bottomStaticHalf: FrameLayout
    private val topLeafHalf: FrameLayout
    private val bottomLeafHalf: FrameLayout
    private val tagView: TextView

    private var currentValue: String = "--"
    private var initialized: Boolean = false
    private var isBreakTheme: Boolean = false

    init {
        setBackgroundResource(R.drawable.bg_flip_card)
        clipToOutline = true
        val density = resources.displayMetrics.density
        val cameraDist = density * 16000f

        topStaticHalf = createHalfContainer(isTop = true, bgRes = R.drawable.bg_flip_top)
        bottomStaticHalf = createHalfContainer(isTop = false, bgRes = R.drawable.bg_flip_bottom)
        topLeafHalf = createHalfContainer(isTop = true, bgRes = R.drawable.bg_flip_top).apply {
            visibility = View.INVISIBLE
            cameraDistance = cameraDist
        }
        bottomLeafHalf = createHalfContainer(isTop = false, bgRes = R.drawable.bg_flip_bottom).apply {
            visibility = View.INVISIBLE
            cameraDistance = cameraDist
        }

        topStaticText = createDigitText(isTop = true)
        bottomStaticText = createDigitText(isTop = false)
        topLeafText = createDigitText(isTop = true)
        bottomLeafText = createDigitText(isTop = false)

        topStaticHalf.addView(topStaticText)
        bottomStaticHalf.addView(bottomStaticText)
        topLeafHalf.addView(topLeafText)
        bottomLeafHalf.addView(bottomLeafText)

        addView(topStaticHalf)
        addView(bottomStaticHalf)
        addView(topLeafHalf)
        addView(bottomLeafHalf)

        // Center 2dp split-flap hinge line
        val hinge = View(context).apply {
            setBackgroundColor(Color.BLACK)
        }
        val hingeHeight = (2f * density).toInt().coerceAtLeast(2)
        addView(hinge, LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, hingeHeight, Gravity.CENTER_VERTICAL))

        // Top-left micro tag ("MIN" or "SEC")
        tagView = TextView(context).apply {
            textSize = 10.5f
            typeface = Typeface.create("sans-serif", Typeface.BOLD)
            letterSpacing = 0.08f
            setTextColor(0xFF7C7C7C.toInt())
            val padH = (12 * density).toInt()
            val padV = (9 * density).toInt()
            setPadding(padH, padV, 0, 0)
        }
        addView(tagView, LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP or Gravity.START))
    }

    fun setTag(label: String) {
        tagView.text = label
    }

    fun setBreakMode(onBreak: Boolean) {
        if (isBreakTheme == onBreak) return
        isBreakTheme = onBreak
        setBackgroundResource(if (onBreak) R.drawable.bg_flip_card_break else R.drawable.bg_flip_card)
        tagView.setTextColor(if (onBreak) 0xFFBC8CFF.toInt() else 0xFF7C7C7C.toInt())
        val topColor = if (onBreak) 0xFFCBA6FF.toInt() else 0xFFD8D8D8.toInt()
        val bottomColor = if (onBreak) 0xFFBC8CFF.toInt() else 0xFFFFFFFF.toInt()
        topStaticText.setTextColor(topColor)
        topLeafText.setTextColor(topColor)
        bottomStaticText.setTextColor(bottomColor)
        bottomLeafText.setTextColor(bottomColor)
    }

    fun setValue(nextVal: String) {
        if (!initialized) {
            initialized = true
            currentValue = nextVal
            topStaticText.text = nextVal
            bottomStaticText.text = nextVal
            topLeafText.text = nextVal
            bottomLeafText.text = nextVal
            return
        }
        if (currentValue == nextVal) return

        val prevVal = currentValue
        currentValue = nextVal

        topLeafHalf.animate().cancel()
        bottomLeafHalf.animate().cancel()

        // Split-flap transition: reveal new top underneath while old top folds down;
        // hold old bottom until new bottom unfolds onto it.
        topStaticText.text = nextVal
        bottomStaticText.text = prevVal
        topLeafText.text = prevVal
        bottomLeafText.text = nextVal

        topLeafHalf.visibility = View.VISIBLE
        topLeafHalf.rotationX = 0f
        bottomLeafHalf.visibility = View.INVISIBLE
        bottomLeafHalf.rotationX = 90f

        topLeafHalf.post {
            topLeafHalf.pivotX = topLeafHalf.width / 2f
            topLeafHalf.pivotY = topLeafHalf.height.toFloat()
            bottomLeafHalf.pivotX = bottomLeafHalf.width / 2f
            bottomLeafHalf.pivotY = 0f

            topLeafHalf.animate()
                .rotationX(-90f)
                .setDuration(200L)
                .setInterpolator(AccelerateInterpolator())
                .setListener(object : AnimatorListenerAdapter() {
                    override fun onAnimationEnd(animation: Animator) {
                        topLeafHalf.visibility = View.INVISIBLE
                        bottomLeafHalf.visibility = View.VISIBLE
                        bottomLeafHalf.animate()
                            .rotationX(0f)
                            .setDuration(210L)
                            .setInterpolator(DecelerateInterpolator())
                            .setListener(object : AnimatorListenerAdapter() {
                                override fun onAnimationEnd(animation: Animator) {
                                    bottomStaticText.text = nextVal
                                    bottomLeafHalf.visibility = View.INVISIBLE
                                }
                            })
                            .start()
                    }
                })
                .start()
        }
    }

    override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {
        super.onLayout(changed, left, top, right, bottom)
        val w = right - left
        val h = bottom - top
        val halfH = h / 2

        topStaticHalf.layout(0, 0, w, halfH)
        topLeafHalf.layout(0, 0, w, halfH)
        bottomStaticHalf.layout(0, halfH, w, h)
        bottomLeafHalf.layout(0, halfH, w, h)

        topStaticText.layout(0, 0, w, h)
        topLeafText.layout(0, 0, w, h)
        bottomStaticText.layout(0, -halfH, w, h - halfH)
        bottomLeafText.layout(0, -halfH, w, h - halfH)
    }

    private fun createHalfContainer(isTop: Boolean, bgRes: Int): FrameLayout {
        return FrameLayout(context).apply {
            setBackgroundResource(bgRes)
            clipChildren = true
            clipToOutline = true
            outlineProvider = object : ViewOutlineProvider() {
                override fun getOutline(view: View, outline: Outline) {
                    val radius = 14f * resources.displayMetrics.density
                    if (isTop) {
                        outline.setRoundRect(0, 0, view.width, view.height + radius.toInt(), radius)
                    } else {
                        outline.setRoundRect(0, -radius.toInt(), view.width, view.height, radius)
                    }
                }
            }
        }
    }

    private fun createDigitText(isTop: Boolean): TextView {
        return TextView(context).apply {
            gravity = Gravity.CENTER
            includeFontPadding = false
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 68f)
            typeface = Typeface.create("sans-serif", Typeface.BOLD)
            fontFeatureSettings = "tnum"
            setTextColor(if (isTop) 0xFFD8D8D8.toInt() else 0xFFFFFFFF.toInt())
        }
    }
}
